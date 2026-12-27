import nextCoreWebVitals from "eslint-config-next/core-web-vitals"
import nextTypescript from "eslint-config-next/typescript"

const eslintConfig = [
  {
    ignores: [
      ".next/",
      "node_modules/",
      "next-env.d.ts",
      "out/",
      "coverage/",
      "playwright-report/",
      "test-results/",
    ],
  },
  ...nextCoreWebVitals,
  ...nextTypescript,
  {
    // Vendored shadcn/ui components target an older React Compiler rule set.
    files: ["src/components/ui/**"],
    rules: {
      "react-hooks/set-state-in-effect": "off",
      "react-hooks/purity": "off",
    },
  },
]

export default eslintConfig
