"""The agent's history and memory for owners: kernel operations, not agent tools (§5.4)."""

from typing import Annotated

from pydantic import Field
from shelter_core import NotFound, action, query

from shelter.agent.agent import Agent
from shelter.agent.records import Fact
from shelter.agent.store import AgentStore
from shelter.agent.wire import (
    AgentRunOut,
    ConversationDetailOut,
    ConversationOut,
    conversation_out,
    run_out,
)
from shelter.auth import Clients

type _Limit = Annotated[int, Field(ge=1, le=200)]


class AgentOps:
    """Owner-only, and no agent tools: `add_kernel` holds them to that."""

    def __init__(self, agent: Agent, store: AgentStore, clients: Clients) -> None:
        self._agent = agent
        self._store = store
        self._clients = clients

    @query("The latest requests to the assistant from every client, newest first.")
    async def runs(self, limit: _Limit = 50) -> list[AgentRunOut]:
        return [run_out(r) for r in await self._store.runs(limit)]

    @query("Conversations with the assistant on every client, the latest first.")
    async def conversations(self, limit: _Limit = 50) -> list[ConversationOut]:
        names = self._names()
        return [
            conversation_out(c, names.get(c.client)) for c in await self._store.conversations(limit)
        ]

    @query("A conversation with its requests, the oldest first.")
    async def conversation(self, id: str) -> ConversationDetailOut:
        found = await self._store.conversation(id)
        if found is None:
            raise NotFound(f"no conversation {id}")
        runs = await self._store.session_runs(id)
        return ConversationDetailOut(
            conversation=conversation_out(found, self._names().get(found.client)),
            runs=[run_out(r) for r in runs],
        )

    @action("Delete a conversation and its requests.", agent=False)
    async def delete_conversation(self, id: str) -> None:
        found = await self._store.conversation(id)
        if found is None or not await self._agent.delete_conversation(found):
            raise NotFound(f"no conversation {id}")

    @query("What the assistant remembers for owners, the oldest first.")
    async def facts(self) -> list[Fact]:
        return await self._store.facts()

    @action("Forget a remembered fact.", agent=False)
    async def forget(self, id: int) -> None:
        if not await self._store.delete_fact(id):
            raise NotFound(f"no fact {id}")

    def _names(self) -> dict[str, str]:
        return {c.id: c.name for c in self._clients.list()}
