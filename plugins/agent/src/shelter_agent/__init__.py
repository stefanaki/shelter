from shelter_core import Plugin

from shelter_agent.agent import PLUGIN_ID
from shelter_agent.connection import Assistant
from shelter_agent.wire import AgentMessage, AgentRequest, ConfirmAnswer

PLUGIN = Plugin(
    PLUGIN_ID, "Assistant", Assistant, models=[AgentMessage, AgentRequest, ConfirmAnswer]
)
