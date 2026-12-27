@AGENTS.md

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

Rules:
- When graphify-out/graph.json exists, run `graphify query "<question>"` before your first grep, search or source-file read for a codebase question, and put this rule in every subagent prompt that explores code. Read raw files only for lines the graph or an earlier read already located. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
- A committed graphify-out/graph.json is rewritten whole on every build, so a large diff to it in a pull request is expected. Do not flag it as churn or suggest skipping the graph rebuild or its hooks.

## Skill `caveman` — mandatory invocation

Invoke `caveman` immediately at the start of every turn, before any other tool.

- First tool call of the turn = `Skill` with `skill: caveman`. No file read, search, Bash, or exploration before it.
- Then apply caveman rules to every response in the turn (terse replies, technical substance intact).
- Only the user's "stop caveman" or "normal mode" disables the style.
- Code, commits, PR text, docs and issues stay in normal prose.

## Compte GitHub — uniquement `doums85`

Toujours le même utilisateur GitHub, `doums85` (Mamadou Faye Seck), pour chaque commit, chaque push et chaque pull request, y compris dans les sessions cloud de Claude. Vercel refuse les déploiements dont l'auteur n'a pas accès à l'équipe Vercel.

- Ne jamais commiter ni pousser sous une autre identité (`claude`, `noreply@anthropic.com`, un utilisateur créé par l'environnement, un auteur par défaut ou inconnu).
- Avant le premier commit d'une session, poser l'identité dans le dépôt : `git config user.name "Mamadou Faye Seck"` et `git config user.email "72397342+doums85@users.noreply.github.com"`.
- Après chaque commit, vérifier avec `git log -1 --format='%an <%ae>'`. Si l'auteur est autre, corriger avec `git commit --amend --reset-author` tant que le commit n'est pas poussé, sinon prévenir l'utilisateur.
- La ligne `Co-Authored-By: Claude …` reste permise (c'est un trailer, pas l'auteur). L'auteur et le committer restent `doums85`.
- Ne jamais créer de compte, d'utilisateur, de jeton ou de clé de déploiement GitHub ou Vercel. Si l'accès manque, le dire à l'utilisateur.
