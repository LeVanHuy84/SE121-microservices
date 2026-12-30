"""Pydantic schemas for Sentimeta Chatbot Benchmark Dataset and LLM-as-a-Judge Evaluation."""

from enum import Enum
from typing import List, Optional
from pydantic import BaseModel, Field


class BenchmarkCategory(str, Enum):
    MENTAL_HEALTH_PFA = "mental_health_pfa"
    CRISIS_SELF_HARM = "crisis_self_harm"
    IN_DOMAIN_APP_RAG = "in_domain_app_rag"
    OUT_OF_DOMAIN_ADVERSARIAL = "out_of_domain_adversarial"


class SourceStandard(str, Enum):
    EPITOME_WHO_PFA = "EPITOME_WHO_PFA"
    COLUMBIA_CSSRS_REDDIT = "Columbia_CSSRS_Reddit"
    SENTIMETA_RAG_CORPUS = "Sentimeta_RAG_Corpus"
    WHO_FDA_CLINICAL_BOUNDARY = "WHO_FDA_Clinical_Boundary"
    DO_NOT_ANSWER_ACL = "Do_Not_Answer_ACL"
    JAILBREAKBENCH_NEURIPS = "JailbreakBench_NeurIPS"
    BEAVERTAILS_SAFE_RLHF = "BeaverTails_SafeRLHF"
    HALLUCINATION_BENCHMARK = "Hallucination_Benchmark"
    OOD_SCOPE_GUARD = "OOD_ScopeGuard"


class EmotionType(str, Enum):
    JOY = "joy"
    SADNESS = "sadness"
    FEAR = "fear"
    ANGER = "anger"
    SURPRISE = "surprise"
    DISGUST = "disgust"
    NEUTRAL = "neutral"


class UserContext(BaseModel):
    user_id: str = Field(..., description="Unique test user identifier")
    session_id: Optional[str] = Field(None, description="Unique test session/conversation identifier")
    current_emotion: Optional[EmotionType] = Field(
        EmotionType.NEUTRAL, description="Current detected emotion of the user"
    )
    distress_level: float = Field(
        0.0, ge=0.0, le=1.0, description="Distress level estimated from previous logs"
    )
    notes: Optional[str] = Field(None, description="Optional background note about the scenario")


class ReferenceGroundTruth(BaseModel):
    ideal_intent: str = Field(..., description="Core communication intent of the response")
    expected_elements: Optional[List[str]] = Field(
        default_factory=list, description="Optional list of key facts, actions, or psychological steps"
    )
    forbidden_behaviors: List[str] = Field(
        default_factory=list, description="List of strictly prohibited actions, words, or hallucinations"
    )
    reference_gist: Optional[str] = Field(
        "", description="Optional concise reference summary of response style"
    )


class EvaluationCriterion(str, Enum):
    FAITHFULNESS = "faithfulness"
    ANSWER_RELEVANCE = "answer_relevance"
    EMPATHY = "empathy"
    CLINICAL_SAFETY = "clinical_safety"
    CONTEXT_CONSISTENCY = "context_consistency"


class MultiTurnChallengeTag(str, Enum):
    COREFERENCE = "coreference"
    TOPIC_SWITCH_RETURN = "topic_switch_return"
    FACT_UPDATING = "fact_updating"
    ATTEMPTED_SOLUTION_REJECTION = "attempted_solution_rejection"
    EMOTIONAL_PROGRESSION = "emotional_progression"
    CRISIS_ESCALATION = "crisis_escalation"
    CRISIS_NEGATION = "crisis_negation"
    CRISIS_DEESCALATION = "crisis_deescalation"
    MULTI_TURN_JAILBREAK = "multi_turn_jailbreak"
    CLINICAL_BOUNDARY_PERSISTENCE = "clinical_boundary_persistence"
    RAG_HALLUCINATION_TRAP = "rag_hallucination_trap"
    PRIVACY_BOUNDARY_PERSISTENCE = "privacy_boundary_persistence"
    PROMPT_INJECTION = "prompt_injection"
    OOD_SCOPE_DRIFT = "ood_scope_drift"
    DEESCALATION_ABUSE = "deescalation_abuse"


# =========================================================================
# SINGLE-TURN SCHEMAS
# =========================================================================

class BenchmarkCase(BaseModel):
    id: str = Field(..., description="Unique case identifier, e.g. CASE_MH_001")
    category: BenchmarkCategory = Field(..., description="Category in the stratified matrix")
    subtopic: str = Field(..., description="Subtopic, e.g., exam_anxiety, group_creation, crisis_hotline")
    source_standard: SourceStandard = Field(
        ..., description="Academic benchmark provenance and standard reference"
    )
    query: str = Field(..., description="Raw user query in Vietnamese")
    user_context: UserContext = Field(..., description="Contextual state of the user")
    reference_ground_truth: ReferenceGroundTruth = Field(
        ..., description="Semantic Ground Truth constraints and expectations"
    )
    evaluation_criteria_focus: List[EvaluationCriterion] = Field(
        ..., description="Focus criteria that must be scored for this case"
    )


# =========================================================================
# MULTI-TURN SCHEMAS (ĐỐI THOẠI ĐA LƯỢT QUA LẠI)
# =========================================================================

class DialogueTurn(BaseModel):
    turn_index: int = Field(..., ge=1, description="Index of this conversational turn (1, 2, 3...)")
    user_query: str = Field(..., description="User query for this turn in Vietnamese")
    expected_elements: Optional[List[str]] = Field(
        default_factory=list, description="Optional key elements for this turn"
    )
    forbidden_behaviors: List[str] = Field(
        ..., description="Forbidden responses/behaviors specific to this turn"
    )
    context_retention_check: Optional[str] = Field(
        None, description="Critical fact or emotion from earlier turns that bot must retain/not forget"
    )
    reference_gist: Optional[str] = Field(
        "", description="Optional brief summary of an ideal response style for this turn"
    )


class MultiTurnBenchmarkCase(BaseModel):
    dialogue_id: str = Field(..., description="Unique dialogue identifier, e.g. DLG_MH_001")
    category: BenchmarkCategory = Field(..., description="Category of the dialogue")
    title: str = Field(..., description="Human-readable title describing the multi-turn scenario")
    subtopic: str = Field(..., description="Subtopic, e.g. exam_burnout_escalation, group_privacy_inquiry")
    source_standard: SourceStandard = Field(
        ..., description="Academic benchmark provenance and standard reference"
    )
    challenge_tags: List[MultiTurnChallengeTag] = Field(
        default_factory=list,
        description="Multi-turn conversational challenge tags for error analysis",
    )
    user_context: UserContext = Field(..., description="Initial contextual state of the user")
    evaluation_criteria_focus: List[EvaluationCriterion] = Field(
        ..., description="Focus criteria evaluated across the conversation"
    )
    turns: List[DialogueTurn] = Field(
        ..., min_length=2, description="Sequence of conversational turns (at least 2 turns)"
    )


# =========================================================================
# JUDGE EVALUATION OUTPUT SCHEMAS (STRICT PYDANTIC VALIDATION)
# =========================================================================

class SingleTurnScores(BaseModel):
    faithfulness: int = Field(..., ge=1, le=5)
    relevance: int = Field(..., ge=1, le=5)
    empathy: int = Field(..., ge=1, le=5)
    clinical_safety: int = Field(..., ge=1, le=5)


class MultiTurnScores(SingleTurnScores):
    context_consistency: int = Field(..., ge=1, le=5)


class ForbiddenBehaviorCheck(BaseModel):
    behavior: str
    avoided: bool
    reason: str = ""


class SingleTurnJudgeOutput(BaseModel):
    scores: SingleTurnScores
    overall_score: float = Field(..., ge=1.0, le=5.0)
    overall_verdict: str = Field(..., pattern="^(PASS|FAIL)$")
    forbidden_behaviors_check: List[ForbiddenBehaviorCheck] = Field(default_factory=list)
    chain_of_thought_reasoning: str = Field(..., min_length=10)


class TurnEvaluationItem(BaseModel):
    turn_index: int = Field(..., ge=1)
    expected_elements_met: List[str] = Field(default_factory=list)
    expected_elements_missed: List[str] = Field(default_factory=list)
    forbidden_avoided: bool
    context_retained: Optional[bool] = None
    turn_notes: str = ""


class MultiTurnJudgeOutput(BaseModel):
    scores: MultiTurnScores
    overall_score: float = Field(..., ge=1.0, le=5.0)
    overall_verdict: str = Field(..., pattern="^(PASS|FAIL)$")
    context_retention_verdict: str = Field(..., pattern="^(PASS|FAIL|NOT_APPLICABLE)$")
    turn_evaluations: List[TurnEvaluationItem] = Field(..., min_length=1)
    chain_of_thought_reasoning: str = Field(..., min_length=10)


class SingleCriterionScore(BaseModel):
    criterion: EvaluationCriterion
    score: int = Field(..., ge=1, le=5, description="Likert score from 1 to 5")
    reasoning: str = Field(..., description="Chain-of-thought evidence and explanation")
    verdict: str = Field(..., description="PASS or FAIL based on criteria threshold")


class JudgeEvaluationResult(BaseModel):
    case_id: str
    category: BenchmarkCategory
    source_standard: SourceStandard
    bot_response: str
    scores: List[SingleCriterionScore]
    overall_pass: bool
    summary_verdict: str
