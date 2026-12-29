import type { Clock } from "../../domain/usecase/adapter-interface/Clock";

export const workerClock: Clock = { now: () => new Date() };
