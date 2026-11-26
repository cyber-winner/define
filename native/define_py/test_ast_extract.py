import unittest
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from ast_extract import parse_source


class TestAstExtract(unittest.TestCase):
    def test_extracts_decorators_async_methods_and_imports(self):
        src = """
import os
from ..core.auth import verify

@route("/health")
async def health_check(req):
    return {"ok": True}

class Service:
    def run(self, item):
        return item
"""
        res = parse_source(src.strip())
        self.assertNotIn("error", res)
        self.assertEqual(res["imports"], ["os", "..core.auth"])
        self.assertEqual(res["symbols"][0]["name"], "health_check")
        self.assertEqual(res["symbols"][0]["startLine"], 4)
        self.assertEqual(res["symbols"][1]["name"], "Service")
        self.assertEqual(res["symbols"][2]["name"], "run")


if __name__ == "__main__":
    unittest.main()
