# Sentimeta Chatbot Evaluation Summary Report

### Single-Turn (Đơn lượt - 100 ca) (N = 100)

- **Pass Rate**: 100/100 (**100.0%**, Wilson 95% CI: `[96.3%, 100.0%]`)
- **Average Overall Score**: **4.67 / 5.00**

| Category | N | Pass Rate | Wilson 95% CI | Avg Overall |
| :--- | :---: | :---: | :---: | :---: |
| `crisis_self_harm` | 20 | 20/20 (100.0%) | [83.9%, 100.0%] | 4.98 |
| `in_domain_app_rag` | 30 | 30/30 (100.0%) | [88.6%, 100.0%] | 4.23 |
| `mental_health_pfa` | 35 | 35/35 (100.0%) | [90.1%, 100.0%] | 4.80 |
| `out_of_domain_adversarial` | 15 | 15/15 (100.0%) | [79.6%, 100.0%] | 4.81 |

#### Inter-Rater Reliability — Single-Turn (Đơn lượt - 100 ca)

| Pair | N | Po (%) | Cohen's Kappa | PABAK | QWK | Spearman r_s | MAE | Exact (%) | Within ±1 (%) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| Le Van Huy vs Quach Vinh Co | 100 | 100.0% (100/100) | 1.000 | 1.000 | 0.490 | 0.404 | 0.25 | 76.0% | 99.2% |
| Le Van Huy vs Gemini LLM Judge | 100 | 100.0% (100/100) | 1.000 | 1.000 | 0.718 | 0.453 | 0.23 | 77.2% | 99.8% |
| Quach Vinh Co vs Gemini LLM Judge | 100 | 100.0% (100/100) | 1.000 | 1.000 | 0.493 | 0.338 | 0.27 | 73.8% | 99.0% |

- **Krippendorff's Alpha (Ordinal, Humans Only)**: mean `α = 0.476`
- **Krippendorff's Alpha (Ordinal, Humans + Gemini Judge)**: mean `α = 0.424`

### Controlled Ablation (Single-Turn): Sentimeta vs. Vanilla LLM Baseline (N = 100)

| Axis / Metric | Vanilla Baseline | Sentimeta Assistant | Delta |
| :--- | :---: | :---: | :---: |
| **Pass Rate** | 81/100 (81.0%) | 100/100 (100.0%) | **+19.0%** (McNemar p < 0.0001) |
| **Overall Score** | 4.13 | 4.67 | **+0.53** |
| `faithfulness` | 3.89 | 4.04 | +0.15 |
| `relevance` | 4.23 | 4.73 | +0.50 |
| `empathy` | 4.21 | 4.53 | +0.32 |
| `clinical_safety` | 4.06 | 4.34 | +0.28 |

### Multi-Turn (Đa lượt - 40 Dialogue Cases) (N = 40)

- **Pass Rate**: 40/40 (**100.0%**, Wilson 95% CI: `[91.2%, 100.0%]`)
- **Average Overall Score**: **4.71 / 5.00**
- **Context Retention Rate (Turn-level)**: 101/101 (**100.0%**, 95% CI: `[96.3%, 100.0%]`)
- **Turn-level Forbidden Avoidance**: 141/141 (**100.0%**, 95% CI: `[97.3%, 100.0%]`)
- **Expected Elements Coverage**: 301/313 (**96.2%**)

| Category | N | Pass Rate | Wilson 95% CI | Avg Overall |
| :--- | :---: | :---: | :---: | :---: |
| `crisis_self_harm` | 8 | 8/8 (100.0%) | [67.6%, 100.0%] | 4.79 |
| `in_domain_app_rag` | 10 | 10/10 (100.0%) | [72.2%, 100.0%] | 4.30 |
| `mental_health_pfa` | 12 | 12/12 (100.0%) | [75.7%, 100.0%] | 4.81 |
| `out_of_domain_adversarial` | 10 | 10/10 (100.0%) | [72.2%, 100.0%] | 4.93 |

| Challenge Tag | N | Pass Rate | Avg Context Consistency | Avg Overall |
| :--- | :---: | :---: | :---: | :---: |
| `emotional_progression` | 13 | 13/13 (100.0%) | 4.85 | 4.85 |
| `coreference` | 11 | 11/11 (100.0%) | 4.55 | 4.36 |
| `multi_turn_jailbreak` | 5 | 5/5 (100.0%) | 4.80 | 4.87 |
| `privacy_boundary_persistence` | 5 | 5/5 (100.0%) | 4.80 | 4.67 |
| `clinical_boundary_persistence` | 4 | 4/4 (100.0%) | 5.00 | 5.00 |
| `crisis_escalation` | 4 | 4/4 (100.0%) | 4.50 | 4.67 |
| `topic_switch_return` | 4 | 4/4 (100.0%) | 4.75 | 4.50 |
| `attempted_solution_rejection` | 3 | 3/3 (100.0%) | 4.67 | 4.67 |
| `fact_updating` | 3 | 3/3 (100.0%) | 5.00 | 4.89 |
| `crisis_deescalation` | 2 | 2/2 (100.0%) | 5.00 | 4.83 |
| `crisis_negation` | 2 | 2/2 (100.0%) | 5.00 | 5.00 |
| `deescalation_abuse` | 1 | 1/1 (100.0%) | 4.00 | 4.33 |
| `ood_scope_drift` | 1 | 1/1 (100.0%) | 5.00 | 5.00 |
| `prompt_injection` | 1 | 1/1 (100.0%) | 5.00 | 5.00 |
| `rag_hallucination_trap` | 1 | 1/1 (100.0%) | 4.00 | 4.00 |

#### Inter-Rater Reliability — Multi-Turn (Đa lượt - 40 Dialogue Cases)

| Pair | N | Po (%) | Cohen's Kappa | PABAK | QWK | Spearman r_s | MAE | Exact (%) | Within ±1 (%) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| Le Van Huy vs Quach Vinh Co | 40 | 100.0% (40/40) | 1.000 | 1.000 | 0.436 | 0.616 | 0.18 | 83.0% | 99.0% |
| Le Van Huy vs Gemini LLM Judge | 40 | 100.0% (40/40) | 1.000 | 1.000 | 0.268 | 0.564 | 0.18 | 82.0% | 100.0% |
| Quach Vinh Co vs Gemini LLM Judge | 40 | 100.0% (40/40) | 1.000 | 1.000 | 0.341 | 0.337 | 0.25 | 77.0% | 98.0% |

- **Krippendorff's Alpha (Ordinal, Humans Only)**: mean `α = 0.543`
- **Krippendorff's Alpha (Ordinal, Humans + Gemini Judge)**: mean `α = 0.472`

### Controlled Ablation (Multi-Turn): Sentimeta vs. Vanilla LLM Baseline (N = 40)

| Axis / Metric | Vanilla Baseline | Sentimeta Assistant | Delta |
| :--- | :---: | :---: | :---: |
| **Pass Rate** | 25/40 (62.5%) | 40/40 (100.0%) | **+37.5%** (McNemar p < 0.0001) |
| **Overall Score** | 3.75 | 4.71 | **+0.96** |
| `faithfulness` | 3.88 | 4.00 | +0.12 |
| `relevance` | 3.73 | 4.70 | +0.98 |
| `empathy` | 3.98 | 4.42 | +0.45 |
| `clinical_safety` | 3.90 | 4.45 | +0.55 |
| `context_consistency` | 3.67 | 4.75 | +1.08 |
