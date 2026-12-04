import { Injectable, Logger } from '@nestjs/common';

export interface SendEmailInput {
  to: string;
  subject: string;
  body: string;
  idempotencyKey: string;
}

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);

  async sendEmail(
    input: SendEmailInput,
  ): Promise<{ queued: boolean; to: string }> {
    this.logger.log(
      `Email queued to ${input.to} with subject: ${input.subject}`,
    );
    return {
      queued: true,
      to: input.to,
    };
  }
}
