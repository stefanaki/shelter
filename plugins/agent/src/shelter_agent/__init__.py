"""The assistant: a model that uses the home's operations as tools (§7.1)."""

from shelter_core import Plugin

from shelter_agent.agent import PLUGIN_ID
from shelter_agent.connection import Assistant

PLUGIN = Plugin(PLUGIN_ID, "Assistant", Assistant)
