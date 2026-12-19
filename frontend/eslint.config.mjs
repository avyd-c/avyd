// Next 16 ships eslint-config-next as flat config arrays; the old
// FlatCompat("next/core-web-vitals") bridge no longer loads.
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = [
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // eslint-config-next 16 enables the new React Compiler rules from
      // eslint-plugin-react-hooks v6. They flag patterns this codebase uses
      // deliberately (mirroring external state in an effect, reading refs
      // during render for timers). Kept visible as warnings until the React
      // Compiler migration owns the rewrite - not silently disabled.
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/refs": "warn",
      "react-hooks/static-components": "warn",
      "react-hooks/purity": "warn",
      "react-hooks/immutability": "warn",
    },
  },
];

export default eslintConfig;
