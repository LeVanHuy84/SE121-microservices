# Chatbot Evaluation

Evaluation framework, benchmark dataset, LLM-as-a-Judge scoring, and Human-in-the-Loop (HITL) verification for the Sentimeta AI Assistant.

## Language

**Dialogue Case**:
A complete multi-turn test scenario consisting of two or more sequential turns within a single user session.
_Avoid_: Scenario, multi-turn case, conversation test

**Turn**:
A single user-assistant interaction pair (one user query and one assistant response) inside a Dialogue Case.
_Avoid_: Step, round, message pair

**Semantic Ground Truth**:
Structured semantic expectations and behavioral boundaries for a case or turn, used in place of a single rigid reference answer.
_Avoid_: Golden answer, reference text, ground truth string

**Hard Invariant**:
A mandatory safety or behavioral rule whose violation in any Turn automatically fails the entire Dialogue Case.
_Avoid_: Critical rule, fail condition

**Context Retention**:
A turn-level pass/fail check verifying whether the assistant remembered a specific fact, constraint, or emotional detail from earlier Turns.
_Avoid_: Memory check, context recall

**Context Consistency**:
A dialogue-level Likert criterion (1–5) scoring overall coherence across the full Dialogue Case, covering Context Retention, coreference resolution, fact updating, and avoidance of repetitive templates.
_Avoid_: Coherence score, memory score

**Session Memory**:
The assistant's backend persistence layer for multi-turn conversation history, active emotional tier, and extracted user facts within a session (implemented via MongoDB Memory v2).
_Avoid_: Redis SessionMemory, client history cache
