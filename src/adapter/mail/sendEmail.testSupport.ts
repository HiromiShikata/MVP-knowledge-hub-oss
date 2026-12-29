export type RecordedMail = { to: string; from: string; subject: string; html: string; text: string };

export const createRecordingSendEmail = () => {
	const state = { fail: false };
	const messages: RecordedMail[] = [];
	const binding = {
		send: async (message: RecordedMail) => {
			if (state.fail) throw new Error("E_DELIVERY_FAILED");
			messages.push(message);
			return { messageId: `test-${messages.length}` };
		},
	} as unknown as SendEmail;
	return { binding, messages, state };
};
