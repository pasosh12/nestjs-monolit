import { BadRequestException, HttpStatus } from '@nestjs/common';
import bcrypt from 'bcrypt';
import { IsNull } from 'typeorm';
import { ChallengeService, OTP } from './challenge.service';
import { AuthChallenge } from './auth-challenge.entity';

const CODE = '123456';
const CODE_HASH = bcrypt.hashSync(CODE, 4);

const makeChallenge = (overrides: Partial<AuthChallenge> = {}): AuthChallenge =>
  Object.assign(new AuthChallenge(), {
    id: 'c1',
    userId: 1,
    purpose: 'registration',
    email: 'user@example.com',
    codeHash: CODE_HASH,
    expiresAt: new Date(Date.now() + OTP.ttlMs),
    attempts: 0,
    lastSentAt: new Date(),
    usedAt: null,
    ...overrides,
  });

describe('ChallengeService', () => {
  let service: ChallengeService;
  const execute = jest.fn();
  const qb = {
    update: jest.fn().mockReturnThis(),
    set: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    execute,
  };
  const repository = {
    delete: jest.fn(),
    create: jest.fn((v: Partial<AuthChallenge>) => v),
    save: jest.fn((v: Partial<AuthChallenge>) => ({ id: 'c1', ...v })),
    findOneBy: jest.fn(),
    update: jest.fn(),
    createQueryBuilder: jest.fn(() => qb),
  };
  const email = { sendCode: jest.fn() };

  beforeEach(() => {
    jest.clearAllMocks();
    service = new ChallengeService(repository as never, email as never);
  });

  describe('create', () => {
    it('replaces pending challenges, stores only a hash and emails the code', async () => {
      const ticket = await service.create(1, 'registration', 'a@b.c');

      expect(repository.delete).toHaveBeenCalledWith({
        userId: 1,
        purpose: 'registration',
        usedAt: IsNull(),
      });
      const [to, purpose, code] = email.sendCode.mock.calls[0] as string[];
      expect([to, purpose]).toEqual(['a@b.c', 'registration']);
      expect(code).toMatch(/^\d{6}$/);

      const saved = repository.save.mock.calls[0][0] as AuthChallenge;
      expect(saved.codeHash).not.toContain(code);
      expect(bcrypt.compareSync(code, saved.codeHash)).toBe(true);
      expect(ticket.challengeId).toBe('c1');
    });
  });

  describe('verify', () => {
    it('marks the challenge used on the right code', async () => {
      repository.findOneBy.mockResolvedValue(makeChallenge());
      execute.mockResolvedValue({ affected: 1 });
      repository.update.mockResolvedValue({ affected: 1 });

      await expect(
        service.verify('c1', 'registration', CODE),
      ).resolves.toMatchObject({ userId: 1 });
      const [where, values] = repository.update.mock.calls[0] as [
        object,
        { usedAt: unknown },
      ];
      expect(where).toEqual({ id: 'c1', usedAt: IsNull() });
      expect(values.usedAt).toBeInstanceOf(Date);
    });

    it('rejects a wrong code and counts the attempt', async () => {
      repository.findOneBy.mockResolvedValue(makeChallenge());
      execute.mockResolvedValue({ affected: 1 });

      await expect(
        service.verify('c1', 'registration', '000000'),
      ).rejects.toThrow(BadRequestException);
      expect(qb.where).toHaveBeenCalledWith('id = :id AND attempts < :max', {
        id: 'c1',
        max: OTP.maxAttempts,
      });
      expect(repository.update).not.toHaveBeenCalled();
    });

    it('returns 429 once attempts are exhausted, even with the right code', async () => {
      repository.findOneBy.mockResolvedValue(
        makeChallenge({ attempts: OTP.maxAttempts }),
      );
      execute.mockResolvedValue({ affected: 0 });

      await expect(
        service.verify('c1', 'registration', CODE),
      ).rejects.toMatchObject({
        status: HttpStatus.TOO_MANY_REQUESTS,
      });
    });

    it('rejects expired, used, unknown and second-use challenges', async () => {
      repository.findOneBy.mockResolvedValueOnce(
        makeChallenge({ expiresAt: new Date(Date.now() - 1) }),
      );
      await expect(service.verify('c1', 'registration', CODE)).rejects.toThrow(
        'Code expired',
      );

      repository.findOneBy.mockResolvedValueOnce(
        makeChallenge({ usedAt: new Date() }),
      );
      await expect(service.verify('c1', 'registration', CODE)).rejects.toThrow(
        'Invalid code',
      );

      repository.findOneBy.mockResolvedValueOnce(null);
      await expect(service.verify('c1', 'registration', CODE)).rejects.toThrow(
        'Invalid code',
      );

      // Parallel verify already used it between the read and the update.
      repository.findOneBy.mockResolvedValueOnce(makeChallenge());
      execute.mockResolvedValueOnce({ affected: 1 });
      repository.update.mockResolvedValueOnce({ affected: 0 });
      await expect(service.verify('c1', 'registration', CODE)).rejects.toThrow(
        'Invalid code',
      );
    });
  });

  describe('resend', () => {
    it('sends a new code to the stored email', async () => {
      repository.findOneBy.mockResolvedValue(
        makeChallenge({ email: 'new@b.c' }),
      );
      execute.mockResolvedValue({ affected: 1 });

      await service.resend('c1', 'registration');

      expect(qb.set).toHaveBeenCalledWith(
        expect.objectContaining({ attempts: 0 }),
      );
      expect(email.sendCode).toHaveBeenCalledWith(
        'new@b.c',
        'registration',
        expect.stringMatching(/^\d{6}$/),
      );
    });

    it('returns 429 within the cooldown and sends nothing', async () => {
      repository.findOneBy.mockResolvedValue(makeChallenge());
      execute.mockResolvedValue({ affected: 0 });

      await expect(service.resend('c1', 'registration')).rejects.toMatchObject({
        status: HttpStatus.TOO_MANY_REQUESTS,
      });
      expect(email.sendCode).not.toHaveBeenCalled();
    });
  });
});
