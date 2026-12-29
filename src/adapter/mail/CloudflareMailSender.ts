import type { MailMessage, MailSender } from "../../domain/usecase/adapter-interface/MailSender";

export class CloudflareMailSender implements MailSender {
	constructor(private readonly binding: SendEmail) {}

	async send(message: MailMessage): Promise<void> {
		await this.binding.send({ to: message.to, from: message.from, subject: message.subject, html: message.html, text: message.text });
	}
}
