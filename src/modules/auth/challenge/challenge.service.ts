import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import bcrypt from 'bcrypt';
import { randomInt } from 'node:crypto';
import { IsNull, Repository } from 'typeorm';
import { AuthChallenge } from '@/modules/auth/challenge/auth-challenge.entity';
import { CodePurpose, EmailService } from '@/modules/email/email.service';

export const OTP = {
  ttlMs: 10 * 60_000,
  maxAttempts: 5,
  resendCooldownMs: 60_000,
  bcryptCost: 10,
} as const;

export interface ChallengeTicket {
  challengeId: string;
  expiresAt: Date;
}

/** API response when the client has to send back an emailed code. */
export type ConfirmationRequired = ChallengeTicket & {
  confirmationRequired: true;
};

export const confirmationRequired = (
  ticket: ChallengeTicket,
): ConfirmationRequired => ({ confirmationRequired: true, ...ticket });

const invalidCode = () => new BadRequestException('Invalid code');
const tooMany = (message: string) =>
  new HttpException(message, HttpStatus.TOO_MANY_REQUESTS);

/**
 * 6-digit email OTP: create, verify (5 attempts, 10 min), resend (once a minute).
 */
@Injectable()
export class ChallengeService {
  constructor(
    @InjectRepository(AuthChallenge)
    private readonly repository: Repository<AuthChallenge>,
    private readonly email: EmailService,
  ) {}

  /** Replaces any pending challenge of the same user and purpose. */
  async create(
    userId: number,
    purpose: CodePurpose,
    email: string,
  ): Promise<ChallengeTicket> {
    await this.repository.delete({ userId, purpose, usedAt: IsNull() });

    const code = this.generateCode();
    const now = Date.now();
    const challenge = await this.repository.save(
      this.repository.create({
        userId,
        purpose,
        email,
        codeHash: await bcrypt.hash(code, OTP.bcryptCost),
        expiresAt: new Date(now + OTP.ttlMs),
        lastSentAt: new Date(now),
      }),
    );

    await this.email.sendCode(email, purpose, code);
    return { challengeId: challenge.id, expiresAt: challenge.expiresAt };
  }

  /** Returns the challenge once the code matches; it can't be used again. */
  async verify(
    id: string,
    purpose: CodePurpose,
    code: string,
  ): Promise<AuthChallenge> {
    const challenge = await this.repository.findOneBy({ id, purpose });
    if (!challenge || challenge.usedAt) {
      throw invalidCode();
    }
    if (challenge.expiresAt.getTime() <= Date.now()) {
      throw new BadRequestException('Code expired');
    }

    // Count the attempt atomically, so parallel guesses can't exceed the limit.
    const counted = await this.repository
      .createQueryBuilder()
      .update()
      .set({ attempts: () => 'attempts + 1' })
      .where('id = :id AND attempts < :max', { id, max: OTP.maxAttempts })
      .execute();
    if (!counted.affected) {
      throw tooMany('Too many attempts, request a new code');
    }

    if (!(await bcrypt.compare(code, challenge.codeHash))) {
      throw invalidCode();
    }

    const used = await this.repository.update(
      { id, usedAt: IsNull() },
      { usedAt: new Date() },
    );
    if (!used.affected) {
      throw invalidCode();
    }
    return challenge;
  }

  /** Sends a new code and resets attempts and expiry. */
  async resend(id: string, purpose: CodePurpose): Promise<ChallengeTicket> {
    const challenge = await this.repository.findOneBy({ id, purpose });
    if (!challenge || challenge.usedAt) {
      throw invalidCode();
    }

    const code = this.generateCode();
    const now = Date.now();
    const expiresAt = new Date(now + OTP.ttlMs);
    const updated = await this.repository
      .createQueryBuilder()
      .update()
      .set({
        codeHash: await bcrypt.hash(code, OTP.bcryptCost),
        attempts: 0,
        expiresAt,
        lastSentAt: new Date(now),
      })
      .where('id = :id AND used_at IS NULL AND last_sent_at <= :threshold', {
        id,
        threshold: new Date(now - OTP.resendCooldownMs),
      })
      .execute();
    if (!updated.affected) {
      throw tooMany('Code was sent recently, try again in a minute');
    }

    await this.email.sendCode(challenge.email, purpose, code);
    return { challengeId: id, expiresAt };
  }

  private generateCode(): string {
    return randomInt(0, 1_000_000).toString().padStart(6, '0');
  }
}
