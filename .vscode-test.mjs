import { defineConfig } from '@vscode/test-cli';

export default defineConfig({
	files: 'out/test/*.test.js', // integration tests only; unit tests in out/test/unit/ run with node --test
});
