import { answerInstructions, renderQuestionMessage } from "../../domain/policy/knowledgeAnswer";
import type { AnswerGenerator } from "../../domain/usecase/adapter-interface/AnswerGenerator";
import { DomainError } from "../../domain/usecase/DomainError";

export const answerModel = "@cf/openai/gpt-oss-120b";

export class WorkersAiAnswerGenerator implements AnswerGenerator {
	constructor(private readonly ai: Ai) {}

	async generate({ question, documents }: Parameters<AnswerGenerator["generate"]>[0]): Promise<string> {
		let output: unknown;
		try {
			output = await this.ai.run(answerModel, {
				messages: [
					{ role: "system", content: answerInstructions },
					{ role: "user", content: renderQuestionMessage(question, documents) },
				],
				max_tokens: 2048,
				reasoning_effort: "low",
			});
		} catch (error) {
			console.error("knowledge answer model call failed", error);
			throw new DomainError("answer_unavailable");
		}
		const content = (output as { choices?: { message?: { content?: unknown } }[] } | null)?.choices?.[0]?.message?.content;
		if (typeof content !== "string" || content.trim() === "") throw new DomainError("answer_unavailable");
		return content;
	}
}
