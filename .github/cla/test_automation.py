import copy
import hashlib
import http.client
import io
import json
import os
import unittest
import urllib.error
import base64
from pathlib import Path
from unittest.mock import Mock, patch

import automation as cla

CONFIG = {
    "active": True, "version": "1.0", "maintainer_github_id": 99,
    "activated_at": "2026-11-29T06:35:25Z", "agreement_commit": "e" * 40,
    "sha256_zh": "a" * 64, "sha256_en": "b" * 64,
}
AT = "2026-11-29T07:04:06Z"
PULL = {"number": 12, "base": {"ref": "main"}, "state": "open",
        "head": {"sha": "c" * 40}, "user": {"id": 42}, "labels": []}
RECORD = {"github_id": 42, "github_login": "contributor", "comment_id": 127,
          "comment_url": "https://github.com/Owner/Lineae/pull/12#issuecomment-127",
          "signed_at": AT, "sha256_zh": CONFIG["sha256_zh"], "sha256_en": CONFIG["sha256_en"]}


class ClaTest(unittest.TestCase):
    def setUp(self):
        self.gh = Mock(repo="Owner/Lineae", root="https://api.github.com", server="https://github.com")
        self.gh.api.return_value = {
            "id": 127, "node_id": "comment-node", "html_url": RECORD["comment_url"],
            "issue_url": "https://api.github.com/repos/Owner/Lineae/issues/12",
            "user": {"id": 42, "type": "User", "login": "contributor"},
            "body": cla.phrase(CONFIG), "created_at": AT, "updated_at": AT,
        }
        self.gh.graph.return_value = {"node": {
            "body": cla.phrase(CONFIG), "createdAt": AT, "updatedAt": AT, "lastEditedAt": None,
            "includesCreatedEdit": False, "userContentEdits": {"totalCount": 0},
        }}

    @patch.dict(os.environ, {"GITHUB_REPOSITORY": "Owner/Lineae", "GITHUB_API_URL": "https://api.github.com",
                             "GITHUB_SERVER_URL": "https://github.com", "GITHUB_GRAPHQL_URL": "https://api.github.com/graphql",
                             "GH_TOKEN": "test-token"})
    @patch.object(cla.time, "sleep")
    @patch.object(cla.urllib.request, "urlopen")
    def test_only_read_operations_retry_remote_disconnects(self, urlopen, sleep):
        gh = cla.GitHub()
        disconnected = http.client.RemoteDisconnected("unexpected EOF")
        urlopen.side_effect = [disconnected, io.BytesIO(b'{"data":{"node":42}}')]
        self.assertEqual(gh.graph("query { node }"), {"node": 42})
        self.assertEqual(urlopen.call_count, 2)
        sleep.assert_called_once()

        urlopen.reset_mock()
        urlopen.side_effect = disconnected
        with self.assertRaises(http.client.RemoteDisconnected):
            gh.graph("mutation { createCommitOnBranch }")
        self.assertEqual(urlopen.call_count, 1)
        urlopen.reset_mock()
        urlopen.side_effect = urllib.error.HTTPError("url", 404, "deleted", None, None)
        with self.assertRaises(urllib.error.HTTPError):
            gh.api("/issues/comments/127")
        self.assertEqual(urlopen.call_count, 1)

    def test_agreement_and_seed_are_unchanged(self):
        root = Path(__file__).resolve().parents[2]
        config = json.loads((root / ".github/cla/config.json").read_text())
        seeds = json.loads((root / cla.REGISTRY).read_text())
        self.assertEqual(config["version"], "1.0")
        self.assertEqual(len(seeds["signatures"]), 3)
        self.assertEqual({row["github_id"] for row in seeds["signatures"]},
                         {331471026, 90745572, 258033477})
        for language, path in [("zh", "CLA.zh-CN.md"), ("en", "CLA.md")]:
            self.assertEqual(config[f"sha256_{language}"], hashlib.sha256((root / path).read_bytes()).hexdigest())

    def test_frozen_agreement_must_match_main(self):
        config = {**CONFIG, "sha256_zh": hashlib.sha256(b"zh").hexdigest(),
                  "sha256_en": hashlib.sha256(b"en").hexdigest()}
        self.gh.contents.side_effect = [json.dumps(config), b"zh", b"zh", b"en", b"revised"]
        with self.assertRaisesRegex(ValueError, "frozen agreement"):
            cla.agreement(self.gh, "f" * 40)

    def test_exact_comment_and_immutable_identity(self):
        self.assertEqual(cla.comment_record(self.gh, CONFIG, 127, number=12, uid=42, created=AT), RECORD)
        self.assertIsNone(cla.comment_record(self.gh, CONFIG, 127, number=13))
        self.assertIsNone(cla.comment_record(self.gh, CONFIG, 127, uid=43))
        self.assertIsNone(cla.comment_record(self.gh, CONFIG, 127, created="2026-11-29T08:00:00Z"))
        self.gh.api.return_value["user"]["login"] = "renamed"
        self.assertTrue(cla.verified_record(self.gh, CONFIG, RECORD))

    def test_rejects_variants_edits_bots_and_invalid_timestamps(self):
        original = copy.deepcopy(self.gh.api.return_value)
        for changes in [
            {"body": original["body"] + "\n"}, {"body": ">" + original["body"]},
            {"updated_at": "2026-11-29T07:04:07Z"}, {"created_at": "2026-11-29T06:00:00Z"},
            {"created_at": "2222-11-29T07:04:06Z", "updated_at": "2222-11-29T07:04:06Z"},
            {"user": {"id": 42, "type": "Bot", "login": "contributor"}},
            {"issue_url": "https://api.github.com/repos/Another/Lineae/issues/12"},
        ]:
            with self.subTest(changes=changes):
                self.gh.api.return_value = {**original, **changes}
                self.assertIsNone(cla.comment_record(self.gh, CONFIG, 127))
        self.gh.api.return_value = original
        for changes in [{"lastEditedAt": AT}, {"includesCreatedEdit": True},
                        {"userContentEdits": {"totalCount": 1}}]:
            with self.subTest(changes=changes):
                original_metadata = self.gh.graph.return_value["node"]
                self.gh.graph.return_value = {"node": {**original_metadata, **changes}}
                self.assertIsNone(cla.comment_record(self.gh, CONFIG, 127))
                self.gh.graph.return_value = {"node": original_metadata}

    def test_deleted_evidence_does_not_pass(self):
        self.gh.api.side_effect = urllib.error.HTTPError("url", 404, "deleted", None, None)
        self.assertFalse(cla.verified_record(self.gh, CONFIG, RECORD))

    @patch.object(cla, "contributors", return_value=({42}, False))
    @patch.object(cla, "comment_record", return_value=RECORD)
    @patch.object(cla, "registry")
    @patch.object(cla.time, "sleep")
    def test_compare_and_swap_retries_without_losing_concurrent_signature(self, _, read, __, ___):
        other = {**RECORD, "github_id": 43, "comment_id": 128}
        main, first, second = "f" * 40, "1" * 40, "2" * 40
        self.gh.head.side_effect = [first, main, second, second, main]
        read.side_effect = [{"version": "1.0", "signatures": []},
                            {"version": "1.0", "signatures": [other]}]
        self.gh.api.return_value = PULL
        self.gh.graph.side_effect = [ValueError("stale expected head"), {"createCommitOnBranch": {}}]
        self.assertTrue(cla.append_signature(self.gh, CONFIG, main, PULL, 127))
        call = self.gh.graph.call_args.kwargs["input"]
        self.assertEqual(call["expectedHeadOid"], second)
        files = call["fileChanges"]["additions"]
        self.assertEqual([item["path"] for item in files], [cla.REGISTRY])
        self.assertEqual(json.loads(base64.b64decode(files[0]["contents"]))["signatures"], [other, RECORD])

    @patch.object(cla, "contributors", return_value=({42}, False))
    @patch.object(cla, "comment_record", return_value=RECORD)
    @patch.object(cla, "registry", return_value={"version": "1.0", "signatures": [RECORD]})
    def test_registration_replay_is_noop(self, *_):
        self.assertFalse(cla.append_signature(self.gh, CONFIG, "f" * 40, PULL, 127, uid=42))
        self.gh.graph.assert_not_called()

    @patch.object(cla, "contributors", return_value=({43}, False))
    @patch.object(cla, "comment_record", return_value=RECORD)
    @patch.object(cla, "registry", return_value={"version": "1.0", "signatures": []})
    def test_non_author_cannot_register_on_someone_elses_pr(self, *_):
        self.assertFalse(cla.append_signature(self.gh, CONFIG, "f" * 40, PULL, 127))
        self.gh.graph.assert_not_called()

    @patch.object(cla, "contributors", return_value=({42, 99}, True))
    @patch.object(cla, "verified_record", return_value=True)
    def test_unassociated_authors_still_require_manual_review(self, *_):
        self.assertEqual(cla.decision(self.gh, PULL, CONFIG, [RECORD], {}), (set(), True))

    @patch.object(cla, "contributors", side_effect=lambda *_: ({42}, False))
    @patch.object(cla, "verified_record", return_value=True)
    def test_manual_review_label_does_not_become_a_signature_waiver(self, *_):
        pr = {**PULL, "labels": [{"name": cla.REVIEW_LABEL}]}
        self.assertEqual(cla.decision(self.gh, pr, CONFIG, [RECORD], {}), (set(), True))
        self.assertEqual(cla.decision(self.gh, pr, CONFIG, [], {}), ({42}, True))

    @patch.object(cla, "set_status")
    @patch.object(cla, "decision", side_effect=[(set(), False), ({43}, False)])
    @patch.object(cla, "agreement", return_value=CONFIG)
    @patch.object(cla, "registry", return_value={"version": "1.0", "signatures": []})
    def test_shared_head_requires_both_pull_requests_to_pass(self, _, __, ___, statuses):
        other = {**PULL, "number": 13}
        self.gh.api.side_effect = [PULL, PULL, other]
        self.gh.pages.return_value = [PULL, other]
        self.assertFalse(cla.verify(self.gh, {}, 12, False))
        self.assertEqual([call.args[2] for call in statuses.call_args_list], ["pending", "failure"])

    @patch.object(cla, "set_status")
    @patch.object(cla, "decision", return_value=(set(), False))
    @patch.object(cla, "agreement", return_value=CONFIG)
    @patch.object(cla, "registry", return_value={"version": "1.0", "signatures": [RECORD]})
    def test_deleted_registry_evidence_rechecks_other_open_pull_requests(self, _, __, decisions, statuses):
        closed = {**PULL, "state": "closed"}
        other = {**PULL, "number": 13}
        self.gh.api.side_effect = [closed, other]
        self.gh.pages.return_value = [other]
        self.gh.contents.return_value = json.dumps({"signatures": [RECORD]})
        self.assertTrue(cla.verify(self.gh, {"action": "deleted", "comment": {"id": 127}}, 12, False))
        self.assertEqual(decisions.call_args.args[1], other)
        self.assertEqual([call.args[2] for call in statuses.call_args_list], ["pending", "success"])

    @patch.object(cla, "agreement", return_value=CONFIG)
    def test_prompt_is_idempotent(self, _):
        self.gh.api.return_value = PULL
        self.gh.pages.return_value = []
        cla.prompt(self.gh, 12)
        endpoint, post = self.gh.api.call_args.args
        self.assertEqual(endpoint, "/issues/12/comments")
        self.assertIn(cla.phrase(CONFIG), post["body"])
        self.gh.api.reset_mock()
        self.gh.pages.return_value = [{"user": {"type": "Bot", "login": "github-actions[bot]"}, **post}]
        cla.prompt(self.gh, 12)
        self.gh.api.assert_called_once_with("/pulls/12")


if __name__ == "__main__":
    unittest.main()
