"""The agent's connection: the model its settings name, the agent's loop, and its store."""

import time

from shelter_core import Connection, ConnectionHost

from shelter_agent.agent import NO_MODEL, Agent
from shelter_agent.llm import LLM, OpenAICompatible
from shelter_agent.settings import AgentSettings
from shelter_agent.store import AgentStore


class Assistant(Connection[AgentSettings]):
    def __init__(self, host: ConnectionHost[AgentSettings]) -> None:
        super().__init__(host)
        self.agent_store = AgentStore(self.store, self.now)
        self.agent = Agent(
            hub=self.hub,
            store=self.agent_store,
            settings=self.settings,
            llm=self.model(),
            clock=self.now,
            locale=self.locale,
        )

    def now(self) -> float:
        return time.time()

    def model(self) -> LLM | None:
        """The model the settings name; None until they name one and its key. A seam for
        tests, as `now` is."""
        key = self.settings.api_key
        if not self.settings.model or key is None:
            return None
        return OpenAICompatible(
            self.http,
            base_url=self.settings.base_url,
            api_key=key.get_secret_value(),
            model=self.settings.model,
            cache=self.settings.cache,
        )

    async def start(self) -> None:
        pass

    async def health(self) -> str | None:
        return NO_MODEL if self.agent.model is None else None
