import type { AnswerEvidence } from "../../policy/knowledgeAnswer";

export interface AnswerGenerator {
	generate(input: { question: string; documents: AnswerEvidence[] }): Promise<string>;
}
