import type { AnswerEvidence } from "../../domain/policy/knowledgeAnswer";
import type { AnswerGenerator } from "../../domain/usecase/adapter-interface/AnswerGenerator";

export class InMemoryAnswerGenerator implements AnswerGenerator {
	readonly calls: { question: string; documents: AnswerEvidence[] }[] = [];

	constructor(private readonly text: string | ((input: { question: string; documents: AnswerEvidence[] }) => string)) {}

	async generate(input: { question: string; documents: AnswerEvidence[] }): Promise<string> {
		this.calls.push(input);
		return typeof this.text === "string" ? this.text : this.text(input);
	}
}
