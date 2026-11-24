"""Operations (§5.3): the one entry point for every call, the catalog and typed proxies."""

from shelter.operations.catalog import (
    KERNEL_NAMESPACES,
    TARGETS_KEY,
    Connections,
    OperationCatalog,
)
from shelter.operations.operations import Operations
from shelter.operations.proxies import EntityProxy, Proxies

__all__ = [
    "KERNEL_NAMESPACES",
    "TARGETS_KEY",
    "Connections",
    "EntityProxy",
    "OperationCatalog",
    "Operations",
    "Proxies",
]
