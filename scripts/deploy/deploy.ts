import { runDeployCli } from "./deployCli.ts";

process.exitCode = await runDeployCli(process.argv.slice(2), process.env, {
	write: (text) => process.stdout.write(text),
	writeError: (text) => process.stderr.write(text),
});
