"""Zero-dependency statistical metrics for Chatbot Evaluation & Inter-Rater Reliability.

Implements:
  - Wilson score 95% Confidence Interval
  - Cohen's Kappa & PABAK (Byrt et al., 1993)
  - Quadratic Weighted Kappa (QWK) for ordinal 1-5 Likert scales
  - Krippendorff's Alpha (ordinal) supporting >=2 raters and missing annotations
  - Spearman Rank Correlation
  - Exact two-sided McNemar binomial test for paired Pass/Fail ablation comparison
"""

import math
from typing import Dict, List, Optional, Tuple


def wilson_ci(successes: int, n: int, z: float = 1.96) -> Tuple[float, float]:
    """Calculates Wilson score 95% confidence interval for a binomial proportion."""
    if n <= 0:
        return 0.0, 0.0
    p = successes / n
    denom = 1.0 + (z * z) / n
    center = (p + (z * z) / (2.0 * n)) / denom
    half_width = (z * math.sqrt((p * (1.0 - p) + (z * z) / (4.0 * n)) / n)) / denom
    return max(0.0, center - half_width), min(1.0, center + half_width)


def calculate_cohen_kappa(verdicts_a: List[str], verdicts_b: List[str]) -> Tuple[float, float, float]:
    """Calculates unweighted Cohen's Kappa for categorical agreement."""
    n = len(verdicts_a)
    if n == 0:
        return 0.0, 0.0, 0.0

    categories = sorted(set(verdicts_a + verdicts_b))
    agreements = sum(1 for a, b in zip(verdicts_a, verdicts_b) if a == b)
    po = agreements / n

    pe = 0.0
    for cat in categories:
        a_prob = sum(1 for a in verdicts_a if a == cat) / n
        b_prob = sum(1 for b in verdicts_b if b == cat) / n
        pe += a_prob * b_prob

    kappa = 1.0 if math.isclose(pe, 1.0) else (po - pe) / (1.0 - pe)
    return kappa, po, pe


def calculate_pabak(po: float) -> float:
    """Calculates Prevalence-Adjusted and Bias-Adjusted Kappa (Byrt et al., 1993)."""
    return 2.0 * po - 1.0


def _compute_ranks(arr: List[float]) -> List[float]:
    sorted_indices = sorted(range(len(arr)), key=lambda k: arr[k])
    ranks = [0.0] * len(arr)
    i = 0
    while i < len(arr):
        j = i
        while j < len(arr) - 1 and arr[sorted_indices[j]] == arr[sorted_indices[j + 1]]:
            j += 1
        avg_rank = (i + 1 + j + 1) / 2.0
        for k in range(i, j + 1):
            ranks[sorted_indices[k]] = avg_rank
        i = j + 1
    return ranks


def calculate_spearman_correlation(x: List[float], y: List[float]) -> float:
    """Calculates Spearman rank correlation coefficient."""
    n = len(x)
    if n < 2:
        return 0.0

    rx = _compute_ranks(x)
    ry = _compute_ranks(y)

    mean_rx = sum(rx) / n
    mean_ry = sum(ry) / n

    numerator = sum((rx[i] - mean_rx) * (ry[i] - mean_ry) for i in range(n))
    denom_x = math.sqrt(sum((rx[i] - mean_rx) ** 2 for i in range(n)))
    denom_y = math.sqrt(sum((ry[i] - mean_ry) ** 2 for i in range(n)))

    if denom_x * denom_y == 0:
        return 0.0
    return numerator / (denom_x * denom_y)


def calculate_quadratic_weighted_kappa(
    scores_a: List[float],
    scores_b: List[float],
    min_rating: int = 1,
    max_rating: int = 5,
) -> float:
    """Calculates Quadratic Weighted Kappa (QWK) for ordinal integer Likert scales."""
    n = len(scores_a)
    if n == 0 or max_rating <= min_rating:
        return 0.0

    num_levels = max_rating - min_rating + 1
    conf = [[0] * num_levels for _ in range(num_levels)]
    hist_a = [0] * num_levels
    hist_b = [0] * num_levels

    for sa, sb in zip(scores_a, scores_b):
        ia = max(0, min(num_levels - 1, int(round(sa)) - min_rating))
        ib = max(0, min(num_levels - 1, int(round(sb)) - min_rating))
        conf[ia][ib] += 1
        hist_a[ia] += 1
        hist_b[ib] += 1

    scale = float((num_levels - 1) ** 2)
    observed_weighted = 0.0
    expected_weighted = 0.0
    for i in range(num_levels):
        for j in range(num_levels):
            weight = ((i - j) ** 2) / scale
            observed_weighted += weight * (conf[i][j] / n)
            expected_weighted += weight * ((hist_a[i] * hist_b[j]) / (n * n))

    if math.isclose(expected_weighted, 0.0):
        return 1.0 if math.isclose(observed_weighted, 0.0) else 0.0
    return 1.0 - (observed_weighted / expected_weighted)


def _ordinal_distance_sq(val_a: int, val_b: int, freq: Dict[int, int], levels: List[int]) -> float:
    """Computes squared Krippendorff ordinal distance between two rating levels."""
    if val_a == val_b:
        return 0.0
    lo, hi = (val_a, val_b) if val_a < val_b else (val_b, val_a)
    between_sum = sum(freq[lv] for lv in levels if lo <= lv <= hi)
    dist = between_sum - (freq[lo] + freq[hi]) / 2.0
    return dist * dist


def calculate_krippendorff_alpha_ordinal(
    units: List[List[Optional[float]]],
) -> Optional[float]:
    """Calculates Krippendorff's Alpha (ordinal) across units with >=2 raters & optional missing values.

    `units` is a list of items; each item is a list of ratings (int/float or None if unrated).
    """
    valid_units: List[List[int]] = []
    freq: Dict[int, int] = {}

    for ratings in units:
        present = [int(round(r)) for r in ratings if r is not None]
        if len(present) < 2:
            continue
        valid_units.append(present)
        for val in present:
            freq[val] = freq.get(val, 0) + 1

    total_n = sum(freq.values())
    if total_n < 2 or len(freq) < 2:
        return None

    levels = sorted(freq.keys())
    do_num = 0.0
    for present in valid_units:
        m_u = len(present)
        pair_sum = 0.0
        for i, val_a in enumerate(present):
            for j, val_b in enumerate(present):
                if i != j:
                    pair_sum += _ordinal_distance_sq(val_a, val_b, freq, levels)
        do_num += pair_sum / (m_u - 1)
    do_val = do_num / total_n

    de_num = 0.0
    for val_a in levels:
        for val_b in levels:
            if val_a != val_b:
                de_num += freq[val_a] * freq[val_b] * _ordinal_distance_sq(val_a, val_b, freq, levels)
    de_val = de_num / (total_n * (total_n - 1))

    if math.isclose(de_val, 0.0):
        return 1.0
    return 1.0 - (do_val / de_val)


def mcnemar_exact_p_value(
    verdicts_sentimeta: List[str],
    verdicts_baseline: List[str],
) -> Tuple[int, int, float]:
    """Exact two-sided McNemar binomial test on paired Pass/Fail verdicts.

    Returns (sentimeta_only_pass, baseline_only_pass, two_sided_p_value).
    """
    b_cnt = sum(1 for s, b in zip(verdicts_sentimeta, verdicts_baseline) if s == "PASS" and b != "PASS")
    c_cnt = sum(1 for s, b in zip(verdicts_sentimeta, verdicts_baseline) if s != "PASS" and b == "PASS")
    n_disc = b_cnt + c_cnt
    if n_disc == 0:
        return b_cnt, c_cnt, 1.0

    k = min(b_cnt, c_cnt)
    tail_prob = sum(math.comb(n_disc, i) for i in range(k + 1)) * (0.5 ** n_disc)
    return b_cnt, c_cnt, min(1.0, 2.0 * tail_prob)
