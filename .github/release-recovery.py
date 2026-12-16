#!/usr/bin/env python3
"""Recover a Changesets publish that did not finish its GitHub steps.

`comment-targets` prints one package name per line. The comment action only
comments the newest tag for a package, so an older tag is an error.

`create-releases` creates a GitHub release for each tag that does not have
one. The body is the changelog entry at that tag. An existing release is
left unchanged. Only a stable @mcansh/vite-plugin-svg-sprite release can be
Latest. Pass PUBLISHED_PACKAGES, the changesets action's published-packages
JSON, instead of TAGS when the push job just published.
"""

import json
import os
import re
import subprocess
import sys

PLUGIN = "@mcansh/vite-plugin-svg-sprite"
TAG = re.compile(
    r"^(@mcansh/[a-z0-9]+(?:-[a-z0-9]+)*)@(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)$"
)
HEADING = re.compile(r"^(#{1,6})\s(.*)$|^(`{3,})", re.M)


def fail(message):
    print(message, file=sys.stderr)
    raise SystemExit(1)


def run(args, check=True, input=None):
    return subprocess.run(
        args,
        check=check,
        input=input,
        text=True,
        capture_output=True,
    )


def can_be_latest(package, version):
    return package == PLUGIN and "-" not in version


def published_package_tags(raw):
    try:
        packages = json.loads(raw)
    except json.JSONDecodeError:
        fail("published-packages is not JSON")
    if not isinstance(packages, list) or not packages:
        fail("published-packages is empty")
    tags = []
    for item in packages:
        if not isinstance(item, dict):
            fail("published-packages entry is not an object")
        name = item.get("name")
        version = item.get("version")
        if not isinstance(name, str) or not isinstance(version, str):
            fail("published-packages entry is missing name or version")
        tags.append(f"{name}@{version}")
    return " ".join(tags)


def tag_input():
    published = os.environ.get("PUBLISHED_PACKAGES", "")
    tags = os.environ.get("TAGS", "")
    if published and tags:
        fail("set TAGS or PUBLISHED_PACKAGES, not both")
    if published:
        return published_package_tags(published)
    return tags


def parse_tags(raw):
    tags = raw.split()
    if not tags:
        fail("tags input is empty")
    parsed = []
    seen = set()
    for tag in tags:
        match = TAG.fullmatch(tag)
        if not match:
            fail(f"not a package tag: {tag}")
        package, version = match.group(1), match.group(2)
        if tag in seen:
            fail(f"duplicate tag: {tag}")
        seen.add(tag)
        parsed.append((tag, package, version))
    return parsed


def changelog_entry(changelog, version):
    position = 0
    start = None
    depth = None
    end = None
    while True:
        match = HEADING.search(changelog, position)
        if not match:
            break
        if match.group(3):
            fence = re.compile("^" + match.group(3), re.M)
            closing = fence.search(changelog, match.end())
            if not closing:
                break
            position = closing.end()
            continue
        heading_depth = len(match.group(1))
        heading = match.group(2).strip()
        position = match.end()
        if heading == version:
            start = match.end()
            depth = heading_depth
            continue
        if start is not None and heading_depth == depth:
            end = match.start()
            break
    if start is None:
        return None
    return changelog[start:end].strip()


def package_changelog(tag, package, version):
    path = f"packages/{package.removeprefix('@mcansh/')}/CHANGELOG.md"
    shown = run(["git", "show", f"{tag}:{path}"], check=False)
    if shown.returncode != 0:
        fail(f"{tag} has no {path}")
    changelog = shown.stdout
    first = changelog.splitlines()[0] if changelog else ""
    if first != f"# {package}":
        fail(f"{path} at {tag} is not the changelog for {package}")
    entry = changelog_entry(changelog, version)
    if not entry:
        fail(f"{path} at {tag} has no entry for {version}")
    return entry


def require_local_tag(tag):
    verified = run(["git", "rev-parse", "--verify", "--quiet", f"refs/tags/{tag}"], check=False)
    if verified.returncode != 0:
        fail(f"tag is not in this checkout: {tag}")


def has_previous_stable(package, version):
    if "-" in version:
        return True
    major, minor, patch = (int(part) for part in version.split(".")[:3])
    expected = major - 1 if minor == 0 and patch == 0 else major
    listed = run(["git", "tag", "-l", f"{package}@*", "--format=%(refname:strip=2)"])
    for name in listed.stdout.splitlines():
        match = TAG.fullmatch(name)
        if not match:
            continue
        other = match.group(2)
        if other == version or "-" in other:
            continue
        if int(other.split(".", 1)[0]) == expected:
            return True
    return False


def newest_tag(package):
    listed = run(
        [
            "git",
            "tag",
            "-l",
            f"{package}@*",
            "--sort=-creatordate",
            "--format=%(refname:strip=2)",
        ]
    )
    names = [line for line in listed.stdout.splitlines() if line]
    if not names:
        fail(f"no tags for {package}")
    return names[0]


def tag_time(tag):
    listed = run(
        ["git", "for-each-ref", "--format=%(creatordate:unix)", f"refs/tags/{tag}"]
    )
    value = listed.stdout.strip()
    if not value:
        fail(f"tag has no creatordate: {tag}")
    return int(value)


def release_exists(tag):
    viewed = run(["gh", "release", "view", tag, "--json", "tagName"], check=False)
    return viewed.returncode == 0


def existing_releases():
    listed = run(
        ["gh", "release", "list", "--limit", "200", "--json", "tagName,isPrerelease"]
    )
    return json.loads(listed.stdout or "[]")


def choose_latest(missing, existing_times):
    """Return the missing tag that should become Latest, or None.

    `missing` is `(tag, time, eligible)` in input order. Only a stable
    @mcansh/vite-plugin-svg-sprite tag is eligible. `existing_times` holds the
    creatordates of existing stable releases of that package.
    """

    eligible = [(tag, time) for tag, time, ok in missing if ok]
    if not eligible:
        return None
    ceiling = max(existing_times, default=None)
    newest = max(time for _tag, time in eligible)
    if ceiling is not None and newest <= ceiling:
        return None
    chosen = None
    for tag, time in eligible:
        if time == newest:
            chosen = tag
    return chosen


def latest_tag(missing, existing):
    if not missing:
        return None
    ranked = []
    for tag in missing:
        match = TAG.fullmatch(tag)
        eligible = match is not None and can_be_latest(match.group(1), match.group(2))
        ranked.append((tag, tag_time(tag), eligible))
    existing_times = []
    for release in existing:
        if release.get("isPrerelease"):
            continue
        tag = release["tagName"]
        match = TAG.fullmatch(tag)
        if match is None or not can_be_latest(match.group(1), match.group(2)):
            continue
        verified = run(
            ["git", "rev-parse", "--verify", "--quiet", f"refs/tags/{tag}"],
            check=False,
        )
        if verified.returncode != 0:
            fail(f"release tag is not in this checkout: {tag}")
        existing_times.append(tag_time(tag))
    return choose_latest(ranked, existing_times)


def comment_targets(tags):
    packages = []
    seen_packages = set()
    for tag, package, version in tags:
        require_local_tag(tag)
        if package in seen_packages:
            fail(f"comment once per package, repeated {package}")
        seen_packages.add(package)
        newest = newest_tag(package)
        if newest != tag:
            fail(
                f"{package} comment follows the newest tag {newest}, not {tag}"
            )
        if not has_previous_stable(package, version):
            fail(
                f"{tag} has no previous stable tag, so the comment action cannot compare it"
            )
        packages.append(package)
    return packages


def create_releases(tags, dry_run):
    for tag, _package, _version in tags:
        require_local_tag(tag)
    missing = []
    notes = {}
    for tag, package, version in tags:
        if release_exists(tag):
            print(f"skip {tag}: GitHub release exists")
            continue
        notes[tag] = package_changelog(tag, package, version)
        missing.append((tag, version))
    chosen = latest_tag([tag for tag, _version in missing], existing_releases())
    for tag, version in missing:
        mark_latest = tag == chosen
        prerelease = "-" in version
        print(
            f"create {tag} latest={str(mark_latest).lower()} prerelease={str(prerelease).lower()}"
        )
        if dry_run:
            continue
        command = [
            "gh",
            "release",
            "create",
            tag,
            "--verify-tag",
            "--title",
            tag,
            "--notes",
            notes[tag],
            f"--latest={str(mark_latest).lower()}",
        ]
        if prerelease:
            command.append("--prerelease")
        created = run(command, check=False)
        if created.returncode == 0:
            continue
        combined = f"{created.stdout}\n{created.stderr}"
        if "already exists" in combined.lower():
            print(f"skip {tag}: GitHub release exists")
            continue
        sys.stderr.write(created.stderr)
        raise SystemExit(created.returncode or 1)


def main():
    if len(sys.argv) < 2 or sys.argv[1] not in {"comment-targets", "create-releases"}:
        fail("usage: release-recovery.py comment-targets|create-releases [--dry-run]")
    tags = parse_tags(tag_input())
    if sys.argv[1] == "comment-targets":
        for package in comment_targets(tags):
            print(package)
        return
    create_releases(tags, "--dry-run" in sys.argv[2:])


if __name__ == "__main__":
    main()
