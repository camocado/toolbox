# What holds outside this repo goes in a skill, not ai-docs/

`ai-docs/` holds only what is specific to this repo: its packages, its conventions, and what enforces them. Practice that would hold in another repo, such as how to write Effect, a CLI or a test, or how to title a PR, goes in a skill in `camocado/skills`, which every repo vendors. Writing it here is quicker, since it needs no change upstream, but each repo then keeps its own copy, the copies drift, and a doc that restates a skill can quietly contradict it.

## Consequences

- A doc here adds to a skill or says how this repo enforces it; it never restates it. Where this repo departs from a skill, the doc says so and names the skill.
- A skill is edited in `camocado/skills`, by a PR there, and never in the copy here, `.agents/skills/`. The operator pulls the change back in once it has merged.
