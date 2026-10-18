export default [
  { ignores: ["**/dist/**", "**/.next/**", "node_modules/**", "coverage/**"] },
  { files: ["**/*.js", "**/*.mjs"], rules: { "no-unused-vars": "error" } }
];
