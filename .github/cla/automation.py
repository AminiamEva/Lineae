"""GitHub-native CLA automation. Only run this module from the default branch."""
import base64
import datetime as dt
import hashlib
import http.client
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request

REGISTRY = ".github/cla/signatures.json"
REGISTRY_BRANCH = "cla-signatures"
REVIEW_LABEL = "cla:manual-review"
HEX40 = re.compile(r"[a-f0-9]{40}")
HEX64 = re.compile(r"[a-f0-9]{64}")
ACCEPTANCE_PREFIX = "I have read and agree to the Lineae CLA v"


class GitHub:
    def __init__(self):
        self.repo = os.environ["GITHUB_REPOSITORY"]
        self.root = os.environ["GITHUB_API_URL"]
        self.server = os.environ["GITHUB_SERVER_URL"]
        self.graphql_url = os.environ["GITHUB_GRAPHQL_URL"]
        self.headers = {
            "Authorization": "Bearer " + os.environ["GH_TOKEN"],
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
        }

    def request(self, url, data=None, *, read_only=False):
        body = None if data is None else json.dumps(data).encode()
        req = urllib.request.Request(url, body, self.headers)
        if body is not None:
            req.add_header("Content-Type", "application/json")
        attempts = 3 if body is None or read_only else 1
        for attempt in range(attempts):
            try:
                with urllib.request.urlopen(req, timeout=30) as response:
                    return json.load(response)
            except urllib.error.HTTPError as exc:
                if exc.code not in (429, 500, 502, 503, 504) or attempt + 1 == attempts:
                    raise
            except (urllib.error.URLError, ConnectionError, TimeoutError, http.client.IncompleteRead):
                if attempt + 1 == attempts:
                    raise
            time.sleep(0.5 * (2 ** attempt))

    def api(self, path, data=None):
        return self.request(f"{self.root}/repos/{self.repo}{path}", data)

    def graph(self, query, **variables):
        reply = self.request(self.graphql_url, {"query": query, "variables": variables},
                             read_only=query.lstrip().startswith("query"))
        if reply.get("errors") or not reply.get("data"):
            raise ValueError("GitHub rejected a CLA GraphQL operation")
        return reply["data"]

    def pages(self, path):
        separator = "&" if "?" in path else "?"
        for page in range(1, 101):
            batch = self.api(f"{path}{separator}per_page=100&page={page}")
            yield from batch
            if len(batch) < 100:
                return
        raise ValueError("GitHub result exceeds the safe pagination limit")

    def head(self, branch):
        sha = self.api("/git/ref/heads/" + branch)["object"]["sha"]
        if not HEX40.fullmatch(sha):
            raise ValueError("Invalid trusted branch SHA")
        return sha

    def contents(self, path, ref):
        data = self.api(f"/contents/{path}?ref={ref}")
        if data["encoding"] != "base64":
            raise ValueError("Unexpected file encoding")
        return base64.b64decode(data["content"])


def timestamp(value):
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ", value):
        raise ValueError("Invalid GitHub timestamp")
    return dt.datetime.fromisoformat(value.replace("Z", "+00:00"))


def positive_id(value):
    return type(value) is int and value > 0


def phrase(config):
    return f'{ACCEPTANCE_PREFIX}{config["version"]} (SHA-256: {config["sha256_zh"]}).'


def agreement(gh, main):
    config = json.loads(gh.contents(".github/cla/config.json", main))
    if config.get("active") is not True:
        return None
    ref = config["agreement_commit"]
    if not HEX40.fullmatch(ref) or not positive_id(config["maintainer_github_id"]):
        raise ValueError("Invalid agreement configuration")
    timestamp(config["activated_at"])
    for path, name in (("CLA.zh-CN.md", "sha256_zh"), ("CLA.md", "sha256_en")):
        expected = config[name]
        frozen = gh.contents(path, ref)
        if (not HEX64.fullmatch(expected) or hashlib.sha256(frozen).hexdigest() != expected
                or gh.contents(path, main) != frozen or any(marker in frozen for marker in (
                    b"TO BE CONFIRMED", b"Draft for review", "待审草案".encode(), "待确认".encode()))):
            raise ValueError("Published agreement differs from the active frozen agreement")
    return config


def registry(gh, ref, config):
    data = json.loads(gh.contents(REGISTRY, ref))
    if data["version"] != config["version"] or not isinstance(data["signatures"], list):
        raise ValueError("Registry version or format mismatch")
    seen = set()
    for record in data["signatures"]:
        cid = record["comment_id"]
        if (not positive_id(cid) or cid in seen or not positive_id(record["github_id"])
                or not isinstance(record["github_login"], str) or not record["github_login"]
                or not isinstance(record["comment_url"], str)
                or any(record.get(key) != config[key] for key in ("sha256_zh", "sha256_en"))
                or timestamp(record["signed_at"]) < timestamp(config["activated_at"])):
            raise ValueError("Invalid registry entry")
        seen.add(cid)
    return data


def open_main(pr):
    return pr["state"] == "open" and pr["base"]["ref"] == "main"


def contributors(gh, pr):
    owner, name = gh.repo.split("/")
    required = {pr["user"]["id"]}
    unresolved = False
    cursor = None
    query = """
    query($owner:String!, $name:String!, $number:Int!, $cursor:String) {
      repository(owner:$owner,name:$name) {
        pullRequest(number:$number) {
          headRefOid
          commits(first:50,after:$cursor) {
            pageInfo { hasNextPage endCursor }
            nodes { commit { authors(first:100) {
              pageInfo { hasNextPage }
              nodes { user { databaseId } }
            } } }
          }
        }
      }
    }
    """
    for _ in range(100):
        pull = gh.graph(query, owner=owner, name=name, number=pr["number"],
                        cursor=cursor)["repository"]["pullRequest"]
        if pull["headRefOid"] != pr["head"]["sha"]:
            raise ValueError("PR head changed during author enumeration")
        page = pull["commits"]
        for node in page["nodes"]:
            authors = node["commit"]["authors"]
            unresolved |= authors["pageInfo"]["hasNextPage"] or not authors["nodes"]
            for author in authors["nodes"]:
                uid = (author["user"] or {}).get("databaseId")
                if positive_id(uid):
                    required.add(uid)
                else:
                    unresolved = True
        if not page["pageInfo"]["hasNextPage"]:
            return required, unresolved
        cursor = page["pageInfo"]["endCursor"]
        if not cursor:
            break
    raise ValueError("Unable to enumerate all PR authors")


def comment_record(gh, config, cid, *, number=None, uid=None, created=None):
    try:
        comment = gh.api(f"/issues/comments/{cid}")
    except urllib.error.HTTPError as exc:
        if exc.code in (404, 410):
            return None
        raise
    user = comment.get("user") or {}
    match = re.fullmatch(re.escape(f"{gh.server}/{gh.repo}/pull/") +
                         rf"(\d+)#issuecomment-{cid}", comment["html_url"])
    signed = timestamp(comment["created_at"])
    if (not positive_id(cid) or comment["id"] != cid or not match
            or (number is not None and int(match[1]) != number)
            or comment["issue_url"] != f"{gh.root}/repos/{gh.repo}/issues/{match[1]}"
            or user.get("type") != "User" or not positive_id(user.get("id"))
            or (uid is not None and user["id"] != uid) or not user.get("login")
            or comment["body"] != phrase(config)
            or signed < timestamp(config["activated_at"])
            or signed > dt.datetime.now(dt.timezone.utc)
            or (created is not None and created != comment["created_at"])
            or comment["updated_at"] != comment["created_at"]):
        return None
    metadata = gh.graph("""
      query($id:ID!) { node(id:$id) { ... on IssueComment {
        body createdAt updatedAt lastEditedAt includesCreatedEdit
        userContentEdits(first:1) { totalCount }
      } } }
    """, id=comment["node_id"])["node"]
    if (not metadata or metadata["body"] != phrase(config)
            or metadata["createdAt"] != comment["created_at"]
            or metadata["updatedAt"] != comment["created_at"]
            or metadata["lastEditedAt"] is not None or metadata["includesCreatedEdit"] is not False
            or metadata["userContentEdits"]["totalCount"] != 0):
        return None
    return {"github_id": user["id"], "github_login": user["login"], "comment_id": cid,
            "comment_url": comment["html_url"], "signed_at": comment["created_at"],
            "sha256_zh": config["sha256_zh"], "sha256_en": config["sha256_en"]}


def verified_record(gh, config, record):
    observed = comment_record(gh, config, record["comment_id"], uid=record["github_id"],
                              created=record["signed_at"])
    # A GitHub rename does not change the account ID or signing evidence.
    return observed is not None and observed["comment_url"] == record["comment_url"]


def append_signature(gh, config, trusted_main, pr, cid, uid=None, created=None):
    required, _ = contributors(gh, pr)
    for attempt in range(8):
        head = gh.head(REGISTRY_BRANCH)
        data = registry(gh, head, config)
        record = comment_record(gh, config, cid, number=pr["number"], uid=uid, created=created)
        if (record is None or record["github_id"] not in required
                or record["github_id"] == config["maintainer_github_id"]):
            print("Comment is not an eligible signature for this PR.")
            return False
        for existing in data["signatures"]:
            if existing["comment_id"] == cid or (existing["github_id"] == record["github_id"]
                                                  and verified_record(gh, config, existing)):
                return False
        latest = gh.api(f'/pulls/{pr["number"]}')
        if (gh.head("main") != trusted_main or not open_main(latest)
                or latest["head"]["sha"] != pr["head"]["sha"]):
            raise ValueError("PR or main changed; retry registration against the current data")
        new_data = {**data, "signatures": [*data["signatures"], record]}
        encoded = base64.b64encode((json.dumps(new_data, indent=2) + "\n").encode()).decode()
        try:
            gh.graph("""
              mutation($input:CreateCommitOnBranchInput!) {
                createCommitOnBranch(input:$input) { commit { oid } }
              }
            """, input={
                "branch": {"repositoryNameWithOwner": gh.repo, "branchName": REGISTRY_BRANCH},
                "expectedHeadOid": head,
                "message": {"headline": f"Register CLA signature from comment {cid}"},
                "fileChanges": {"additions": [{"path": REGISTRY, "contents": encoded}]},
            })
            return True
        except (ValueError, urllib.error.HTTPError):
            if gh.head(REGISTRY_BRANCH) == head or attempt == 7:
                raise
            time.sleep(0.25 * (attempt + 1))
    raise AssertionError("Unreachable registration retry state")


def output(key, value):
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as stream:
        stream.write(f"{key}={value}\n")


def register(gh, event, number):
    pr = gh.api(f"/pulls/{number}")
    if not open_main(pr):
        return
    trusted = gh.head("main")
    config = agreement(gh, trusted)
    if not config:
        return
    comment = event.get("comment")
    if comment:
        uid = event["sender"]["id"]
        if (event["action"] != "created" or event["issue"]["number"] != number
                or not positive_id(uid) or comment["user"]["id"] != uid
                or comment["body"] != phrase(config) or comment["updated_at"] != comment["created_at"]):
            return
        cid, created = comment["id"], comment["created_at"]
    else:
        uid = created = None
        cid = int(event["inputs"]["comment_id"])
    if append_signature(gh, config, trusted, pr, cid, uid, created):
        output("recheck", "true")


def set_status(gh, head, state, description):
    gh.api("/statuses/" + head, {"state": state, "context": "cla/verified",
                                "description": description,
                                "target_url": f"{gh.server}/{gh.repo}/blob/main/CONTRIBUTING.md"})


def decision(gh, pr, config, records, evidence_cache):
    ids, unresolved = contributors(gh, pr)
    ids.discard(config["maintainer_github_id"])
    for record in records:
        uid, cid = record["github_id"], record["comment_id"]
        if uid in ids:
            if cid not in evidence_cache:
                evidence_cache[cid] = verified_record(gh, config, record)
            if evidence_cache[cid]:
                ids.remove(uid)
    manual = unresolved or any(label["name"] == REVIEW_LABEL for label in pr["labels"])
    return ids, manual


def verify(gh, event, number, recheck):
    target = gh.api(f"/pulls/{number}")
    related = [target] if open_main(target) else []
    comment = event.get("comment")
    changed_evidence = comment is not None and event["action"] in ("edited", "deleted")
    if changed_evidence:
        branch = gh.head(REGISTRY_BRANCH)
        existing = json.loads(gh.contents(REGISTRY, branch))
        if not any(item["comment_id"] == comment["id"] for item in existing["signatures"]):
            return
    if not related and not (recheck or changed_evidence):
        return
    # A commit status is shared by every open PR with the same head.
    open_prs = list(gh.pages("/pulls?state=open&base=main"))
    if recheck or changed_evidence:
        related = open_prs
    heads = {pr["head"]["sha"] for pr in related}
    groups = {head: [pr for pr in open_prs if pr["head"]["sha"] == head] for head in heads}
    failed = False
    for head, prs in sorted(groups.items()):
        if not prs:
            continue
        try:
            for attempt in range(3):
                trusted = gh.head("main")
                config = agreement(gh, trusted)
                if not config:
                    break
                set_status(gh, head, "pending", "Checking contributor signatures")
                branch = gh.head(REGISTRY_BRANCH)
                records = registry(gh, branch, config)["signatures"]
                cache = {}
                decisions = [decision(gh, pr, config, records, cache) for pr in prs]
                for pr in prs:
                    latest = gh.api(f'/pulls/{pr["number"]}')
                    if (not open_main(latest) or latest["head"]["sha"] != head
                            or latest["labels"] != pr["labels"]):
                        raise ValueError("PR head or review state changed; rerun the check")
                if gh.head("main") != trusted or gh.head(REGISTRY_BRANCH) != branch:
                    continue
                missing = any(ids for ids, _ in decisions)
                manual = any(review for _, review in decisions)
                if missing or manual:
                    set_status(gh, head, "failure", "CLA missing or manual review required; see contribution guide")
                    for pr, (ids, review) in zip(prs, decisions):
                        print(f'PR {pr["number"]}: missing account IDs {sorted(ids)}; manual review {review}')
                        if pr["number"] == number and ids:
                            output("prompt", number)
                    if any(pr["number"] == number for pr in prs):
                        failed = True
                else:
                    set_status(gh, head, "success", "All identified contributors have verified CLA records")
                break
            else:
                raise ValueError("Registry kept changing during verification")
        except Exception as exc:
            print(f"CLA verification unavailable for {head}: {type(exc).__name__}")
            set_status(gh, head, "error", "CLA verification unavailable; maintainer review required")
            failed = True
    return not failed


def prompt(gh, number):
    pr = gh.api(f"/pulls/{number}")
    if not open_main(pr):
        return
    config = agreement(gh, gh.head("main"))
    if not config:
        return
    marker = f'<!-- lineae-cla:{config["version"]}:{config["sha256_zh"]} -->'
    for comment in gh.pages(f"/issues/{number}/comments"):
        author = comment.get("user") or {}
        if author.get("type") == "Bot" and author.get("login") == "github-actions[bot]" and comment["body"].startswith(marker):
            return
    ref = f'{gh.server}/{gh.repo}/blob/{config["agreement_commit"]}'
    gh.api(f"/issues/{number}/comments", {"body": f"""{marker}
Lineae requires an active CLA signature from the PR author and each identified commit author or co-author. If you have not signed this version, read the [Chinese agreement]({ref}/CLA.zh-CN.md) and [English translation]({ref}/CLA.md), then post this exact, unedited comment on this PR:

```text
{phrase(config)}
```

The comment and registry record are public. Please keep private identity or authority evidence out of comments. See [CONTRIBUTING.md]({gh.server}/{gh.repo}/blob/main/CONTRIBUTING.md) for manual review and `/cla check`.
"""})


def main():
    if os.environ.get("GITHUB_REF") != "refs/heads/main":
        raise SystemExit("CLA automation must run on the default branch")
    action = sys.argv[1]
    endpoint = GitHub()
    if action == "prompt":
        prompt(endpoint, int(os.environ["CLA_PR_NUMBER"]))
        return
    with open(os.environ["GITHUB_EVENT_PATH"], encoding="utf-8") as stream:
        event = json.load(stream)
    number = int((event.get("pull_request") or event.get("issue") or
                  {"number": event.get("inputs", {}).get("pr")})["number"])
    if action == "register":
        register(endpoint, event, number)
    elif action == "verify":
        if verify(endpoint, event, number, os.environ.get("CLA_RECHECK") == "true") is False:
            raise SystemExit(1)
    else:
        raise SystemExit("Unknown CLA action")


if __name__ == "__main__":
    main()
