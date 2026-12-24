"""Levels follow XP (#244). The server raises `profiles.level` whenever it
adds XP, in the same transaction, so every client sees the same level.

The rule matches `levelForXp` in packages/shared/src/logic/achievements.ts:
200 XP reaches level 2, 300 more reaches 3, 400 more reaches 4, and so on.
"""

from app.models.profile import Profile


def xp_for_level(level: int) -> int:
    """Total XP needed to reach `level`: the sum of n × 100 for n = 2..level."""
    return sum(n * 100 for n in range(2, level + 1))


def level_for_xp(xp: int) -> int:
    """The level a total of XP has reached."""
    level = 1
    while xp >= xp_for_level(level + 1):
        level += 1
    return level


def add_xp(profile: Profile, amount: int) -> None:
    """Adds XP and raises the level to match. A level never goes down here:
    only Start over sets it back to 1."""
    profile.xp = (profile.xp or 0) + amount
    profile.level = max(profile.level or 1, level_for_xp(profile.xp))
