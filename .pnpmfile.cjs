// The @typescript-eslint toolchain is built on the TypeScript 6 compiler API, which
// TypeScript 7 (the native Go compiler) no longer exports: 7.1 ships a different API
// under its own entry points. On TS 7, 7.1 included, those packages refuse to load
// ("typescript-eslint does not support TS 7.0"), so they must keep resolving the
// TypeScript 6.0 API side-by-side (Microsoft's documented migration pattern). pnpm
// overrides cannot retarget a peer dependency, so this hook turns the `typescript` peer
// of @typescript-eslint/* into a real pinned dependency: those packages link their own
// private TS 6 copy while the workspace builds with TS 7. Lint here is not type-aware
// (no projectService), so the parser-only TS 6 API has no effect on lint results.
// Drop this file once typescript-eslint supports TS 7 outside its experimental backend
// (peer range still <6.1.0 in 8.77.0, December 2026):
// https://github.com/typescript-eslint/typescript-eslint/issues/10940
const TS_FOR_ESLINT_TOOLCHAIN = '6.0.3';

function readPackage(pkg) {
  if (
    pkg.name &&
    pkg.name.startsWith('@typescript-eslint/') &&
    pkg.peerDependencies &&
    pkg.peerDependencies.typescript
  ) {
    delete pkg.peerDependencies.typescript;
    if (pkg.peerDependenciesMeta) {
      delete pkg.peerDependenciesMeta.typescript;
    }
    pkg.dependencies = { ...pkg.dependencies, typescript: TS_FOR_ESLINT_TOOLCHAIN };
  }
  return pkg;
}

module.exports = { hooks: { readPackage } };
