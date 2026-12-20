import { Injectable, Logger } from '@nestjs/common';
import { createTransport, Transporter } from 'nodemailer';
import { ConfigService } from '@/core/config/config.service';

export type CodePurpose =
  | 'registration'
  | 'login'
  | 'email-change'
  | 'deletion';

const SUBJECTS: Record<CodePurpose, string> = {
  registration: 'Confirm your registration',
  login: 'Your login code',
  'email-change': 'Confirm your new email',
  deletion: 'Confirm account deletion',
};

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);

  private readonly transport: Transporter;

  constructor(private readonly config: ConfigService) {
    this.transport = createTransport({
      host: config.get('SMTP_HOST'),
      port: config.get('SMTP_PORT'),
      secure: config.get('SMTP_SECURE'),
      auth: {
        user: config.get('SMTP_USER'),
        pass: config.get('SMTP_PASSWORD'),
      },
    });
  }

  async sendCode(
    to: string,
    purpose: CodePurpose,
    code: string,
  ): Promise<void> {
    // Never log the full code in production.
    if (this.config.get('NODE_ENV') !== 'production') {
      this.logger.log(`${purpose} code for ${to}: ${code}`);
    }

    await this.transport.sendMail({
      from: this.config.get('SMTP_FROM'),
      to,
      subject: SUBJECTS[purpose],
      text: `Your code: ${code}\nIt expires in 10 minutes.`,
    });
  }
}
