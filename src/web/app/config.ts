/// <reference types="vite/client" />

export type WebConfig = { operatorName: string | undefined; termsUrl: string | undefined };

export const webConfig: WebConfig = {
	operatorName: import.meta.env.VITE_OPERATOR_NAME || undefined,
	termsUrl: import.meta.env.VITE_TERMS_URL || undefined,
};

export const productName = "ナレッジハブ";
