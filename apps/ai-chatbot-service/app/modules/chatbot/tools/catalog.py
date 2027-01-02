from __future__ import annotations

from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class ToolDefinition:
    name: str
    domain: str
    description: str
    parameters: dict[str, Any]
    target_service: str
    policy_scope: str = "personal"

    def to_openai_tool(self) -> dict[str, Any]:
        return {
            "type": "function",
            "function": {
                "name": self.name,
                "description": self.description,
                "parameters": self.parameters,
            },
        }


# ==============================================================================
# Domain 1: Social & Friends (user-social-service)
# ==============================================================================
GET_MY_FRIEND_REQUESTS = ToolDefinition(
    name="get_my_friend_requests",
    domain="social",
    target_service="user-social-service",
    description="Lấy danh sách các lời mời kết bạn đang chờ người dùng hiện tại phản hồi hoặc đồng ý.",
    parameters={
        "type": "object",
        "properties": {
            "limit": {
                "type": "integer",
                "description": "Số lượng lời mời tối đa cần lấy (mặc định 10)",
                "default": 10,
            }
        },
        "required": [],
    },
)

GET_FRIEND_RECOMMENDATIONS = ToolDefinition(
    name="get_friend_recommendations",
    domain="social",
    target_service="user-social-service",
    description="Gợi ý bạn bè mới phù hợp dựa trên sở thích chung, bạn bè chung hoặc hoạt động gần đây.",
    parameters={
        "type": "object",
        "properties": {
            "limit": {
                "type": "integer",
                "description": "Số lượng gợi ý tối đa cần lấy (mặc định 5)",
                "default": 5,
            }
        },
        "required": [],
    },
)

GET_USER_RELATIONSHIP = ToolDefinition(
    name="get_user_relationship",
    domain="social",
    target_service="user-social-service",
    description=(
        "Kiểm tra mối quan hệ giữa người dùng hiện tại và một người dùng khác "
        "(đã kết bạn, đang chờ, hoặc chưa kết bạn) theo tên hoặc ID."
    ),
    parameters={
        "type": "object",
        "properties": {
            "target_name": {
                "type": "string",
                "description": "Tên hiển thị hoặc username của người dùng cần kiểm tra quan hệ",
            },
            "target_user_id": {
                "type": "string",
                "description": "Mã ID của người dùng nếu đã biết từ ngữ cảnh hoặc lượt tra cứu trước",
            },
        },
        "required": [],
    },
)

GET_MY_FRIENDS = ToolDefinition(
    name="get_my_friends",
    domain="social",
    target_service="user-social-service",
    description="Lấy tổng số lượng và danh sách bạn bè hiện tại trong danh bạ mạng xã hội của tôi.",
    parameters={
        "type": "object",
        "properties": {
            "limit": {
                "type": "integer",
                "description": "Số lượng bạn bè cần lấy (mặc định 5, tối đa 10)",
                "default": 5,
            }
        },
        "required": [],
    },
)

SEARCH_USERS = ToolDefinition(
    name="search_users",
    domain="social",
    target_service="search-recommendation-service",
    policy_scope="public",
    description="Tìm kiếm người dùng hoặc bạn bè trên mạng xã hội bằng tên hiển thị hoặc username (tối đa 3 kết quả).",
    parameters={
        "type": "object",
        "properties": {
            "query": {
                "type": "string",
                "description": "Tên hoặc username người dùng cần tìm",
            }
        },
        "required": ["query"],
    },
)

# ==============================================================================
# Domain 2: Groups (group-service & search-recommendation-service)
# ==============================================================================
SEARCH_GROUPS = ToolDefinition(
    name="search_groups",
    domain="groups",
    target_service="search-recommendation-service",
    policy_scope="public",
    description="Tìm kiếm các nhóm cộng đồng trên mạng xã hội theo tên hoặc chủ đề quan tâm.",
    parameters={
        "type": "object",
        "properties": {
            "query": {
                "type": "string",
                "description": "Từ khóa tên nhóm hoặc chủ đề cần tìm",
            }
        },
        "required": ["query"],
    },
)

GET_GROUP_CONTEXT = ToolDefinition(
    name="get_group_context",
    domain="groups",
    target_service="group-service",
    description="Lấy thông tin chi tiết, quy tắc, admin và trạng thái thành viên của một nhóm cụ thể theo tên nhóm hoặc ngữ cảnh đang xem.",
    parameters={
        "type": "object",
        "properties": {
            "group_name": {
                "type": "string",
                "description": "Tên nhóm cần xem thông tin chi tiết",
            },
            "group_id": {
                "type": "string",
                "description": "Mã ID của nhóm (tự động lấy từ màn hình hiện tại nếu có)",
            },
        },
        "required": [],
    },
)

GET_MY_GROUPS = ToolDefinition(
    name="get_my_groups",
    domain="groups",
    target_service="group-service",
    description="Lấy danh sách các nhóm mà người dùng đang tham gia làm thành viên hoặc quản trị viên.",
    parameters={
        "type": "object",
        "properties": {
            "limit": {
                "type": "integer",
                "description": "Số lượng nhóm tối đa cần lấy (mặc định 10)",
                "default": 10,
            }
        },
        "required": [],
    },
)

GET_GROUP_INVITATIONS = ToolDefinition(
    name="get_group_invitations",
    domain="groups",
    target_service="group-service",
    description="Lấy danh sách các lời mời tham gia nhóm đang chờ người dùng phản hồi.",
    parameters={
        "type": "object",
        "properties": {
            "limit": {
                "type": "integer",
                "description": "Số lượng lời mời tối đa (mặc định 5)",
                "default": 5,
            }
        },
        "required": [],
    },
)

GET_GROUP_RECOMMENDATIONS = ToolDefinition(
    name="get_group_recommendations",
    domain="groups",
    target_service="group-service",
    description="Gợi ý các nhóm cộng đồng phù hợp với sở thích hoặc xu hướng quan tâm của người dùng.",
    parameters={
        "type": "object",
        "properties": {
            "limit": {
                "type": "integer",
                "description": "Số lượng gợi ý tối đa (mặc định 5)",
                "default": 5,
            }
        },
        "required": [],
    },
)

# ==============================================================================
# Domain 3: Emotions & Music (emotion-intelligence-service & music-service)
# ==============================================================================
GET_MY_EMOTION_SUMMARY = ToolDefinition(
    name="get_my_emotion_summary",
    domain="emotions",
    target_service="emotion-intelligence-service",
    description="Lấy tóm tắt và phân tích cảm xúc gần đây của người dùng hiện tại.",
    parameters={
        "type": "object",
        "properties": {},
        "required": [],
    },
)

GET_MY_EMOTION_TRENDS = ToolDefinition(
    name="get_my_emotion_trends",
    domain="emotions",
    target_service="emotion-intelligence-service",
    description="Lấy báo cáo xu hướng và biến động cảm xúc (tích cực, tiêu cực, biến động) theo tuần hoặc tháng.",
    parameters={
        "type": "object",
        "properties": {
            "period": {
                "type": "string",
                "enum": ["week", "month"],
                "description": "Khoảng thời gian: 'week' (tuần) hoặc 'month' (tháng)",
                "default": "week",
            }
        },
        "required": [],
    },
)

GET_RECOMMENDED_MUSIC_FOR_MOOD = ToolDefinition(
    name="get_recommended_music_for_mood",
    domain="emotions",
    target_service="music-service",
    policy_scope="public",
    description="Gợi ý danh sách bài hát giúp cải thiện hoặc phù hợp với tâm trạng hiện tại của người dùng.",
    parameters={
        "type": "object",
        "properties": {
            "mood": {
                "type": "string",
                "description": "Tâm trạng mong muốn hoặc hiện tại (ví dụ: vui vẻ, thư giãn, tập trung, nhẹ nhàng)",
            }
        },
        "required": [],
    },
)

GET_MINDFULNESS_EXERCISES = ToolDefinition(
    name="get_mindfulness_exercises",
    domain="emotions",
    target_service="emotion-intelligence-service",
    policy_scope="public",
    description="Lấy các gợi ý và thông tin chi tiết về cảm xúc, bài tập thư giãn tâm trí hoặc chăm sóc tinh thần của người dùng.",
    parameters={
        "type": "object",
        "properties": {
            "emotion_type": {
                "type": "string",
                "description": "Trạng thái cảm xúc hiện tại (ví dụ: căng thẳng, lo âu, mệt mỏi, áp lực)",
            }
        },
        "required": [],
    },
)

GET_MY_INTERVENTION_HISTORY = ToolDefinition(
    name="get_my_intervention_history",
    domain="emotions",
    target_service="emotion-intelligence-service",
    policy_scope="personal",
    description="Lấy lịch sử các cảnh báo rủi ro và gợi ý can thiệp hỗ trợ tâm lý chủ động gần đây của người dùng hiện tại.",
    parameters={
        "type": "object",
        "properties": {
            "limit": {
                "type": "integer",
                "description": "Số lượng bản ghi tối đa cần lấy (mặc định 10, tối đa 20)",
                "default": 10,
            }
        },
        "required": [],
    },
)

# ==============================================================================
# Domain 4: Content & Feed (content-feed-service)
# ==============================================================================
GET_MY_POSTS_OVERVIEW = ToolDefinition(
    name="get_my_posts_overview",
    domain="content",
    target_service="content-feed-service",
    description="Lấy thống kê và danh sách bài viết gần đây cùng lượt tương tác của người dùng.",
    parameters={
        "type": "object",
        "properties": {
            "limit": {
                "type": "integer",
                "description": "Số lượng bài viết cần lấy (mặc định 5)",
                "default": 5,
            }
        },
        "required": [],
    },
)

GET_POST_COMMENTS_SUMMARY = ToolDefinition(
    name="get_post_comments_summary",
    domain="content",
    target_service="content-feed-service",
    description="Lấy tóm tắt nội dung và các ý kiến chính trong bình luận của bài viết đang xem hoặc bài viết gần nhất của tôi.",
    parameters={
        "type": "object",
        "properties": {
            "post_id": {
                "type": "string",
                "description": "Mã ID bài viết (không bắt buộc; mặc định lấy bài đang xem hoặc bài gần nhất)",
            }
        },
        "required": [],
    },
)

SEARCH_POSTS = ToolDefinition(
    name="search_posts",
    domain="content",
    target_service="search-recommendation-service",
    policy_scope="public",
    description="Tìm kiếm bài viết trên mạng xã hội theo từ khóa, nội dung hoặc chủ đề.",
    parameters={
        "type": "object",
        "properties": {
            "query": {
                "type": "string",
                "description": "Từ khóa hoặc chủ đề bài viết cần tìm",
            }
        },
        "required": ["query"],
    },
)

GET_MY_SAVED_POSTS = ToolDefinition(
    name="get_my_saved_posts",
    domain="content",
    target_service="content-feed-service",
    description="Lấy danh sách các bài viết mà người dùng đã lưu lại để xem sau.",
    parameters={
        "type": "object",
        "properties": {
            "limit": {
                "type": "integer",
                "description": "Số lượng bài viết đã lưu cần lấy (mặc định 5)",
                "default": 5,
            }
        },
        "required": [],
    },
)

GET_TRENDING_POSTS = ToolDefinition(
    name="get_trending_posts",
    domain="content",
    target_service="content-feed-service",
    policy_scope="public",
    description="Lấy top 3 bài viết thịnh hành và được quan tâm nhiều nhất gần đây trên mạng xã hội Sentimeta.",
    parameters={
        "type": "object",
        "properties": {
            "limit": {
                "type": "integer",
                "description": "Số lượng bài viết thịnh hành cần lấy (mặc định 3, tối đa 3)",
                "default": 3,
            }
        },
        "required": [],
    },
)

# ==============================================================================
# Domain 5: Account & Safety (notification-service, user-social-service, moderation-service)
# ==============================================================================
GET_MY_UNREAD_NOTIFICATIONS = ToolDefinition(
    name="get_my_unread_notifications",
    domain="account",
    target_service="notification-service",
    description="Lấy số lượng và danh sách tóm tắt các thông báo mới nhất chưa đọc của người dùng.",
    parameters={
        "type": "object",
        "properties": {
            "limit": {
                "type": "integer",
                "description": "Số lượng thông báo tối đa (mặc định 5)",
                "default": 5,
            }
        },
        "required": [],
    },
)

GET_MY_PRIVACY_SETTINGS = ToolDefinition(
    name="get_my_privacy_settings",
    domain="account",
    target_service="user-social-service",
    description="Lấy thông tin cấu hình và cài đặt quyền riêng tư hiện tại của tài khoản người dùng.",
    parameters={
        "type": "object",
        "properties": {},
        "required": [],
    },
)

GET_UNREAD_MESSAGES_SUMMARY = ToolDefinition(
    name="get_unread_messages_summary",
    domain="account",
    target_service="chat-service",
    description="Lấy tổng số tin nhắn chưa đọc và tóm tắt các cuộc trò chuyện có tin nhắn mới.",
    parameters={
        "type": "object",
        "properties": {
            "limit": {
                "type": "integer",
                "description": "Số lượng cuộc trò chuyện tối đa cần kiểm tra (mặc định 10)",
                "default": 10,
            }
        },
        "required": [],
    },
)

# Registry of all 22 tools
ALL_TOOLS: dict[str, ToolDefinition] = {
    # Social
    GET_MY_FRIENDS.name: GET_MY_FRIENDS,
    SEARCH_USERS.name: SEARCH_USERS,
    GET_MY_FRIEND_REQUESTS.name: GET_MY_FRIEND_REQUESTS,
    GET_FRIEND_RECOMMENDATIONS.name: GET_FRIEND_RECOMMENDATIONS,
    GET_USER_RELATIONSHIP.name: GET_USER_RELATIONSHIP,
    # Groups
    SEARCH_GROUPS.name: SEARCH_GROUPS,
    GET_GROUP_CONTEXT.name: GET_GROUP_CONTEXT,
    GET_MY_GROUPS.name: GET_MY_GROUPS,
    GET_GROUP_INVITATIONS.name: GET_GROUP_INVITATIONS,
    GET_GROUP_RECOMMENDATIONS.name: GET_GROUP_RECOMMENDATIONS,
    # Emotions & Music
    GET_MY_EMOTION_SUMMARY.name: GET_MY_EMOTION_SUMMARY,
    GET_MY_EMOTION_TRENDS.name: GET_MY_EMOTION_TRENDS,
    GET_MY_INTERVENTION_HISTORY.name: GET_MY_INTERVENTION_HISTORY,
    GET_RECOMMENDED_MUSIC_FOR_MOOD.name: GET_RECOMMENDED_MUSIC_FOR_MOOD,
    GET_MINDFULNESS_EXERCISES.name: GET_MINDFULNESS_EXERCISES,
    # Content
    GET_TRENDING_POSTS.name: GET_TRENDING_POSTS,
    SEARCH_POSTS.name: SEARCH_POSTS,
    GET_MY_POSTS_OVERVIEW.name: GET_MY_POSTS_OVERVIEW,
    GET_POST_COMMENTS_SUMMARY.name: GET_POST_COMMENTS_SUMMARY,
    GET_MY_SAVED_POSTS.name: GET_MY_SAVED_POSTS,
    # Account
    GET_MY_UNREAD_NOTIFICATIONS.name: GET_MY_UNREAD_NOTIFICATIONS,
    GET_MY_PRIVACY_SETTINGS.name: GET_MY_PRIVACY_SETTINGS,
    GET_UNREAD_MESSAGES_SUMMARY.name: GET_UNREAD_MESSAGES_SUMMARY,
}

DOMAIN_TOOLS: dict[str, list[ToolDefinition]] = {
    "social": [
        GET_MY_FRIENDS,
        SEARCH_USERS,
        GET_MY_FRIEND_REQUESTS,
        GET_FRIEND_RECOMMENDATIONS,
        GET_USER_RELATIONSHIP,
    ],
    "groups": [
        GET_MY_GROUPS,
        SEARCH_GROUPS,
        GET_GROUP_RECOMMENDATIONS,
        GET_GROUP_INVITATIONS,
        GET_GROUP_CONTEXT,
    ],
    "emotions": [
        GET_MY_EMOTION_SUMMARY,
        GET_MY_EMOTION_TRENDS,
        GET_MY_INTERVENTION_HISTORY,
        GET_RECOMMENDED_MUSIC_FOR_MOOD,
        GET_MINDFULNESS_EXERCISES,
    ],
    "content": [
        GET_TRENDING_POSTS,
        SEARCH_POSTS,
        GET_MY_POSTS_OVERVIEW,
        GET_POST_COMMENTS_SUMMARY,
        GET_MY_SAVED_POSTS,
    ],
    "account": [
        GET_MY_UNREAD_NOTIFICATIONS,
        GET_UNREAD_MESSAGES_SUMMARY,
        GET_MY_PRIVACY_SETTINGS,
    ],
}


PROPOSE_ACCOUNT_ACTION = ToolDefinition(
    name="propose_account_action",
    domain="action",
    target_service="ai-chatbot-service",
    policy_scope="personal",
    description=(
        "Đề xuất thao tác tài khoản toàn cục không mơ hồ đối tượng để người dùng xác nhận trên giao diện "
        "(KHÔNG tự thực thi). Không dùng cho thao tác gắn với người dùng hay nhóm cụ thể."
    ),
    parameters={
        "type": "object",
        "properties": {
            "action_name": {
                "type": "string",
                "enum": [
                    "mark_all_notifications_read",
                ],
                "description": "Tên hành động toàn cục hợp lệ trong danh mục được phép đề xuất",
            },
            "params": {
                "type": "object",
                "description": "Tham số của hành động ({} cho mark_all_notifications_read)",
            },
            "reason": {
                "type": "string",
                "description": "Mô tả ngắn gọn, rõ ràng cho người dùng về thao tác sắp xác nhận",
            },
        },
        "required": ["action_name", "params"],
    },
)


def get_tool_by_name(name: str) -> ToolDefinition | None:
    return ALL_TOOLS.get(name)
