import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { expect, it } from 'vitest';

const root = path.resolve(__dirname, '..');
const EXTENSIONS = ['.tsx', '.ts', '.jsx', '.js', '/index.tsx', '/index.ts', '/index.js'];

const resolveLocal = (from: string, spec: string): string | null => {
    if (!spec.startsWith('.')) return null;
    const base = path.resolve(path.dirname(from), spec.split('?')[0]);
    if (existsSync(base) && statSync(base).isFile()) return base;
    for (const ext of EXTENSIONS) if (existsSync(base + ext)) return base + ext;
    return null;
};

/** 入口的静态依赖（不含 import() 和只引类型的 import），也就是首屏一定会下载的源码。 */
const staticClosure = (entry: string): Set<string> => {
    const seen = new Set([path.resolve(root, entry)]);
    const queue = [...seen];
    while (queue.length) {
        const file = queue.shift()!;
        if (!/\.[jt]sx?$/.test(file)) continue;
        const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, false);
        for (const statement of source.statements) {
            let spec: string | null = null;
            if (ts.isImportDeclaration(statement)) {
                const clause = statement.importClause;
                if (clause?.isTypeOnly) continue;
                const named = clause?.namedBindings;
                if (clause && !clause.name && named && ts.isNamedImports(named) && named.elements.length && named.elements.every(e => e.isTypeOnly)) continue;
                spec = (statement.moduleSpecifier as ts.StringLiteral).text;
            } else if (ts.isExportDeclaration(statement) && statement.moduleSpecifier && !statement.isTypeOnly) {
                spec = (statement.moduleSpecifier as ts.StringLiteral).text;
            }
            const target = spec && resolveLocal(file, spec);
            if (target && !seen.has(target)) { seen.add(target); queue.push(target); }
        }
    }
    return new Set([...seen].map(file => path.relative(root, file).split(path.sep).join('/')));
};

// 这些模块只在调度触发、选了特殊皮肤、有公告或打开协议时才用到，按需加载（docs/static-resource-cache.md）。
// 哪天又被静态引进首屏，这里会挂。
it('按需加载的模块不在首屏静态依赖里', () => {
    const startup = staticClosure('index.tsx');
    expect(startup.has('context/OSContext.tsx')).toBe(true);
    for (const file of [
        'utils/vrWorld/runSession.ts',
        'utils/worldHome/engine.ts',
        'utils/worldHome/prompts.ts',
        'components/os/TamagotchiHome.tsx',
        'components/os/MobileGameHome.tsx',
        'utils/dateStylePresets.ts',
        'components/UpdateNotificationEvent.tsx',
        'components/CanaryChangelog.tsx',
        'utils/canaryChangelog.ts',
        'legal/privacy-policy.md',
        'legal/user-agreement.md',
        'legal/privacy-policy.en.md',
        'legal/user-agreement.en.md',
        'legal/crisis-support.md',
        'legal/crisis-support.en.md',
    ]) expect(startup.has(file), file).toBe(false);
});
