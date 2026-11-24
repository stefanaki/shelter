"""The agent's connection: the model its settings name, the agent's loop, its store, its
channel, and the history operations for owners."""

import time
from typing import Annotated

from pydantic import Field
from shelter_core import Connection, ConnectionHost, NotFound, action, query

from shelter_agent.agent import NO_MODEL, Agent
from shelter_agent.channel import AgentChannel
from shelter_agent.llm import LLM, OpenAICompatible
from shelter_agent.records import Fact
from shelter_agent.settings import AgentSettings
from shelter_agent.store import AgentStore
from shelter_agent.wire import (
    AgentRunOut,
    ConversationDetailOut,
    ConversationOut,
    conversation_out,
    run_out,
)

type Limit = Annotated[int, Field(ge=1, le=200)]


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
        self.chat = AgentChannel(self.agent, self.agent_store, self.channel)

    def now(self) -> float:
        return time.time()

    def model(self) -> LLM | None:
        """The model the settings name; None until they name one and its key. Tests put a
        double here."""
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
        self.spawn(self.chat.run())

    async def health(self) -> str | None:
        return NO_MODEL if self.agent.model is None else None

    # -- history, for owners ----------------------------------------------------------------

    @query("The latest requests to the assistant from every client, newest first.", ui=False)
    async def runs(self, limit: Limit = 50) -> list[AgentRunOut]:
        return [run_out(r) for r in await self.agent_store.runs(limit)]

    @query("Conversations with the assistant on every client, the latest first.", ui=False)
    async def conversations(self, limit: Limit = 50) -> list[ConversationOut]:
        names = self._client_names()
        return [
            conversation_out(c, names.get(c.client))
            for c in await self.agent_store.conversations(limit)
        ]

    @query("A conversation with its requests, the oldest first.", ui=False)
    async def conversation(self, id: str) -> ConversationDetailOut:
        found = await self.agent_store.conversation(id)
        if found is None:
            raise NotFound(f"no conversation {id}")
        runs = await self.agent_store.session_runs(id)
        return ConversationDetailOut(
            conversation=conversation_out(found, self._client_names().get(found.client)),
            runs=[run_out(r) for r in runs],
        )

    @action("Delete a conversation and its requests.", agent=False, ui=False)
    async def delete_conversation(self, id: str) -> None:
        found = await self.agent_store.conversation(id)
        if found is None or not await self.agent.delete_conversation(found):
            raise NotFound(f"no conversation {id}")

    @query("What the assistant remembers for owners, the oldest first.", ui=False)
    async def facts(self) -> list[Fact]:
        return await self.agent_store.facts()

    @action("Forget a remembered fact.", agent=False, ui=False)
    async def forget(self, id: str) -> None:
        if not await self.agent_store.delete_fact(id):
            raise NotFound(f"no fact {id}")

    def _client_names(self) -> dict[str, str]:
        return {c.id: c.name for c in self.hub.clients.paired()}
