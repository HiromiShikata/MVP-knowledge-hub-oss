import { describe, expect, it } from "vitest";
import { answerInstructions } from "../../domain/policy/knowledgeAnswer";
import { DomainError } from "../../domain/usecase/DomainError";
import { answerModel, WorkersAiAnswerGenerator } from "./WorkersAiAnswerGenerator";

const documents = [{ number: 1, title: "返品", versionNumber: 2, body: "返品の期限は30日以内です。" }];

const aiReturning = (output: unknown, calls: { model: string; input: unknown }[] = []) =>
	({
		run: async (model: string, input: unknown) => {
			calls.push({ model, input });
			if (output instanceof Error) throw output;
			return output;
		},
	}) as unknown as Ai;

describe("WorkersAiAnswerGenerator", () => {
	it("sends the instructions and the evidence to the fixed model as chat messages", async () => {
		const calls: { model: string; input: unknown }[] = [];
		const text = await new WorkersAiAnswerGenerator(aiReturning({ choices: [{ message: { content: "30日です[1]。" } }] }, calls)).generate({
			question: "返品の期限は",
			documents,
		});
		expect(text).toBe("30日です[1]。");
		expect(calls[0].model).toBe("@cf/openai/gpt-oss-120b");
		expect(answerModel).toBe("@cf/openai/gpt-oss-120b");
		const input = calls[0].input as { messages: { role: string; content: string }[] };
		expect(input.messages[0]).toEqual({ role: "system", content: answerInstructions });
		expect(input.messages[1].content).toContain('<document number="1" title="返品" version="2">');
		expect(input.messages[1].content).toContain("質問:\n返品の期限は");
	});

	it("reports a model failure or an empty answer as unavailable, not as no evidence", async () => {
		const failing = new WorkersAiAnswerGenerator(aiReturning(new Error("upstream")));
		await expect(failing.generate({ question: "q", documents })).rejects.toThrow(DomainError);
		const empty = new WorkersAiAnswerGenerator(aiReturning({ choices: [{ message: { content: null } }] }));
		await expect(empty.generate({ question: "q", documents })).rejects.toMatchObject({ code: "answer_unavailable" });
		const malformed = new WorkersAiAnswerGenerator(aiReturning({}));
		await expect(malformed.generate({ question: "q", documents })).rejects.toMatchObject({ code: "answer_unavailable" });
	});
});
