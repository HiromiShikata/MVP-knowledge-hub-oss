import type { MailMessage, MailSender } from "../../domain/usecase/adapter-interface/MailSender";

export class MemoryMailSender implements MailSender {
	readonly sent: MailMessage[] = [];
	failNext = 0;
	hangNext = false;
	hung = 0;

	async send(message: MailMessage): Promise<void> {
		if (this.failNext > 0) {
			this.failNext -= 1;
			throw new Error("E_DELIVERY_FAILED");
		}
		if (this.hangNext) {
			this.hangNext = false;
			this.hung += 1;
			return new Promise<void>(() => {});
		}
		this.sent.push(message);
	}
}
