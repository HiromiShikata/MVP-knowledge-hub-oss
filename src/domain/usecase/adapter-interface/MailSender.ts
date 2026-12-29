export type MailMessage = { to: string; from: string; subject: string; html: string; text: string };

export interface MailSender {
	send(message: MailMessage): Promise<void>;
}
