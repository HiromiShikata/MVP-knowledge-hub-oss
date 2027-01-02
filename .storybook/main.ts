import tailwindcss from "@tailwindcss/vite";
import { defineMain } from "@storybook/react-vite/node";

export default defineMain({
	framework: "@storybook/react-vite",
	stories: ["../src/web/**/*.stories.@(ts|tsx)"],
	viteFinal: async (config) => ({ ...config, plugins: [...(config.plugins ?? []), tailwindcss()] }),
});
