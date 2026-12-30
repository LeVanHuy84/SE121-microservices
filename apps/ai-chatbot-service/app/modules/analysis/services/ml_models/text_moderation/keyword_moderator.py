import re
from typing import Dict, Set


class KeywordModerator:
    def __init__(self):
        # Tier 1: Hard Block (Nhãn 4: ILLEGAL_PORN - Cấm tuyệt đối, không phụ thuộc ngữ cảnh)
        self.illegal_porn_keywords: Set[str] = {
            # Sexual explicit / Pornography (Tiếng Anh & Viết tắt)
            "sex",
            "porn",
            "xxx",
            "xnxx",
            "xvideos",
            "xvideo",
            "nude",
            "naked",
            "erotic",
            "nsfw",
            "jav",
            "hentai",
            "onlyfans",
            "stripchat",
            "orgasm",
            "gangbang",
            "blowjob",
            "handjob",
            "cumshot",
            "pornhub",
            "redtube",
            "youporn",
            # Sexual explicit (Tiếng Việt)
            "địt nhau",
            "chịch nhau",
            "đụ nhau",
            "phịch nhau",
            "chịch",
            "đụ",
            "xoạc nhau",
            "nện nhau",
            "phim sex",
            "ảnh sex",
            "ảnh nude",
            "lộ clip sex",
            "show hàng",
            "hiếp dâm",
            "cưỡng hiếp",
            "loạn luân",
            "ấu dâm",
        }

        # Tier 1B: Hard Block Severe Vulgar Profanity (Chửi thề/tục tĩu nặng, bộ phận sinh dục thô bạo)
        # Lưu ý: Không chặn các từ cảm thán/viết tắt nhẹ như vl, vc, vãi, hoặc từ dễ nhầm nghĩa (cu, bướm, lon, cac)
        self.severe_profanity_keywords: Set[str] = {
            "cặc",
            "cặk",
            "lồn",
            "lồz",
            "loz",
            "buồi",
            "địt",
            "đĩ",
            "dái",
        }

        # Substring / Exact patterns for hard block explicit terms
        self.illegal_porn_exact_patterns = [
            re.compile(r"(?<!\w)" + re.escape(kw) + r"(?!\w)", re.IGNORECASE)
            for kw in self.illegal_porn_keywords
        ]
        self.severe_profanity_exact_patterns = [
            re.compile(r"(?<!\w)" + re.escape(kw) + r"(?!\w)", re.IGNORECASE)
            for kw in self.severe_profanity_keywords
        ]

    def analyze(self, text: str) -> Dict:
        """
        Runs Tier 1 Fast Regex Keyword Filter (<1ms).
        Returns:
          - blocked: bool
          - label: str ("ILLEGAL_PORN" if blocked else "CLEAN")
          - label_code: int (4 if blocked else 0)
          - matchedKeywords: List[str]
          - flags: Dict[str, bool]
        """
        text_clean = text.strip()
        if not text_clean:
            return {
                "blocked": False,
                "label": "CLEAN",
                "label_code": 0,
                "matchedKeywords": [],
                "flags": {},
            }

        # 1. Check Hard Block (Label 4: ILLEGAL_PORN)
        matched_hard = []
        for kw, pattern in zip(
            self.illegal_porn_keywords, self.illegal_porn_exact_patterns
        ):
            if pattern.search(text_clean):
                matched_hard.append(kw)

        if matched_hard:
            return {
                "blocked": True,
                "label": "ILLEGAL_PORN",
                "label_code": 4,
                "matchedKeywords": matched_hard,
                "flags": {},
                "reason": "Chứa nội dung khiêu dâm hoặc đồi trụy vi phạm tiêu chuẩn cộng đồng.",
            }

        # 2. Check Hard Block Severe Profanity (mapped to Label 2: HATE_SPEECH)
        matched_profanity = []
        for kw, pattern in zip(
            self.severe_profanity_keywords, self.severe_profanity_exact_patterns
        ):
            if pattern.search(text_clean):
                matched_profanity.append(kw)

        if matched_profanity:
            return {
                "blocked": True,
                "label": "HATE_SPEECH",
                "label_code": 2,
                "matchedKeywords": matched_profanity,
                "flags": {},
                "reason": "Chứa ngôn từ thô tục nghiêm trọng vi phạm tiêu chuẩn cộng đồng.",
            }

        return {
            "blocked": False,
            "label": "CLEAN",
            "label_code": 0,
            "flags": {},
            "matchedKeywords": [],
        }
