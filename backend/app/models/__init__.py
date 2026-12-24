"""Every model, imported so `Base.metadata` is complete for Alembic."""

from app.db.base import Base
from app.models.ai import AIIntervention, AIObservabilityLog, UserAIModel
from app.models.chat import ChatMessage, Conversation
from app.models.community import (
    CommunityBlock,
    CommunityComment,
    CommunityInteraction,
    CommunityReaction,
    CommunityReport,
)
from app.models.goals import Achievement, Goal, GoalCompletion, UserAchievement
from app.models.journal import JournalEntry
from app.models.notifications import (
    Notification,
    NotificationDelivery,
    PushDevice,
    PushSubscription,
    PushTicket,
)
from app.models.profile import OnlineMember, Profile
from app.models.recovery import (
    CheckIn,
    CopingActivity,
    Motivation,
    Reflection,
    Relapse,
    Supporter,
    Trigger,
)
from app.models.users import (
    AppRole,
    EmailToken,
    GoogleAccount,
    LoginAttempt,
    RefreshToken,
    User,
    UserRole,
)
from app.models.wearables import BiometricLog, HealthConnection, PhoneHealthLink

__all__ = [
    "Base",
    "AIIntervention",
    "AIObservabilityLog",
    "Achievement",
    "AppRole",
    "BiometricLog",
    "HealthConnection",
    "PhoneHealthLink",
    "ChatMessage",
    "CheckIn",
    "CommunityBlock",
    "CommunityComment",
    "CommunityInteraction",
    "CommunityReaction",
    "CommunityReport",
    "Conversation",
    "CopingActivity",
    "EmailToken",
    "Goal",
    "GoalCompletion",
    "GoogleAccount",
    "JournalEntry",
    "LoginAttempt",
    "Motivation",
    "Notification",
    "NotificationDelivery",
    "OnlineMember",
    "Profile",
    "PushDevice",
    "PushSubscription",
    "PushTicket",
    "RefreshToken",
    "Reflection",
    "Relapse",
    "Supporter",
    "Trigger",
    "User",
    "UserAchievement",
    "UserAIModel",
    "UserRole",
]
