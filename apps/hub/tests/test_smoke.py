from importlib.resources import files

import shelter


def test_the_package_is_typed() -> None:
    assert files(shelter).joinpath("py.typed").is_file()
