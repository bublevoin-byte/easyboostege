#!/usr/bin/python3
"""Pinned issue54 owner capsule template; invoke with Python -I -S and no arguments.

The owner separately authenticates this generated file before invocation. Nothing
here creates, changes, or removes an installed file or maintenance-control root.
"""
import fcntl
import hashlib
import json
import os
import re
import stat
import sys


CAPSULE_ROOT = __CAPSULE_ROOT_JSON__
MANIFEST_SHA256 = __MANIFEST_SHA256_JSON__
PROFILE_SHA256 = __PROFILE_SHA256_JSON__
APPROVAL_SHA256 = __APPROVAL_SHA256_JSON__
PHASE = "startup"
TOKEN = re.compile(r"[a-f0-9]{64}\Z")
DECIMAL = re.compile(r"(?:0|[1-9][0-9]*)\Z")
MAX_BYTES = 512 * 1024 * 1024
MAX_JSON_BYTES = 1024 * 1024
DIRECTORIES = {}
FILES = {}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def keys(value, expected):
    return isinstance(value, dict) and set(value) == set(expected)


def absolute(value):
    require(isinstance(value, str) and value.startswith("/")
            and not value.startswith("//") and "\x00" not in value
            and os.path.normpath(value) == value, "noncanonical absolute path")
    return value


def relative(value, allow_root=False):
    require(isinstance(value, str), "invalid capsule name")
    if value == "." and allow_root:
        return value
    require(0 < len(value) < 4096 and not value.startswith("/")
            and all(re.fullmatch(r"[A-Za-z0-9_.-]+", item)
                    and item not in (".", "..") for item in value.split("/")),
            "unsafe capsule name")
    return value


def json_bytes(value):
    return (json.dumps(value, separators=(",", ":"), ensure_ascii=False) + "\n").encode()


def strict_json(value):
    def unique(pairs):
        result = {}
        for key, item in pairs:
            require(key not in result, "duplicate JSON key")
            result[key] = item
        return result
    require(len(value) <= MAX_JSON_BYTES, "JSON exceeds byte bound")
    return json.loads(value.decode("utf-8"), object_pairs_hook=unique,
                      parse_constant=lambda _: require(False, "nonfinite JSON value"))


def allocation(value):
    return (value.st_dev, value.st_ino, value.st_uid, value.st_gid, value.st_mode)


def file_identity(value):
    return allocation(value) + (value.st_nlink, value.st_size,
                               value.st_mtime_ns, value.st_ctime_ns)


def retained(descriptor):
    # Never let an ordinary open occupy the three handoff descriptors.
    try:
        return fcntl.fcntl(descriptor, fcntl.F_DUPFD_CLOEXEC, 10)
    finally:
        os.close(descriptor)


def directory(location):
    location = absolute(location)
    if location in DIRECTORIES:
        return DIRECTORIES[location][0]
    if location == "/":
        descriptor = retained(os.open("/", os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW))
        before = os.fstat(descriptor)
    else:
        parent = directory(os.path.dirname(location))
        name = os.path.basename(location)
        before = os.stat(name, dir_fd=parent, follow_symlinks=False)
        descriptor = retained(os.open(name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW,
                                      dir_fd=parent))
        require(allocation(before) == allocation(os.fstat(descriptor))
                == allocation(os.stat(name, dir_fd=parent, follow_symlinks=False)),
                "directory changed while opening")
    require(stat.S_ISDIR(before.st_mode) and before.st_uid == 0 and before.st_gid == 0,
            "directory is not root-owned")
    permissions = stat.S_IMODE(before.st_mode)
    require(not permissions & 0o022 or (location == "/tmp" and permissions == 0o1777),
            "unsafe writable ancestor directory")
    DIRECTORIES[location] = (descriptor, before)
    return descriptor


def open_file(location, mode, maximum=MAX_BYTES):
    location = absolute(location)
    if location in FILES:
        descriptor, identity = FILES[location]
        require(stat.S_IMODE(identity.st_mode) == mode and identity.st_size <= maximum,
                "repeated file requirement changed")
        return descriptor
    parent = directory(os.path.dirname(location))
    name = os.path.basename(location)
    before = os.stat(name, dir_fd=parent, follow_symlinks=False)
    require(stat.S_ISREG(before.st_mode) and before.st_uid == before.st_gid == 0
            and before.st_nlink == 1 and stat.S_IMODE(before.st_mode) == mode
            and 0 <= before.st_size <= maximum, "file ownership, mode, links or size invalid")
    descriptor = retained(os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK,
                                  dir_fd=parent))
    require(file_identity(before) == file_identity(os.fstat(descriptor))
            == file_identity(os.stat(name, dir_fd=parent, follow_symlinks=False)),
            "file changed while opening")
    FILES[location] = (descriptor, before)
    return descriptor


def inspect_file(location, expected_size=None, expected_hash=None, capture=False):
    descriptor, before = FILES[location]
    require(expected_size is None or before.st_size == expected_size, "file size mismatch")
    require(not capture or before.st_size <= MAX_JSON_BYTES, "capture exceeds byte bound")
    result = bytearray() if capture else None
    hasher = hashlib.sha256()
    position = 0
    while position < before.st_size:
        value = os.pread(descriptor, min(1024 * 1024, before.st_size - position), position)
        require(bool(value), "file ended before authenticated size")
        hasher.update(value)
        if capture:
            result.extend(value)
        position += len(value)
    require(file_identity(before) == file_identity(os.fstat(descriptor)),
            "file changed during hashing")
    require(expected_hash is None or hasher.hexdigest() == expected_hash, "file SHA256 mismatch")
    return bytes(result) if capture else hasher.hexdigest()


def recheck_paths():
    for location, (descriptor, before) in DIRECTORIES.items():
        observed = os.stat(location, follow_symlinks=False) if location == "/" else os.stat(
            os.path.basename(location), dir_fd=DIRECTORIES[os.path.dirname(location)][0],
            follow_symlinks=False)
        require(allocation(before) == allocation(os.fstat(descriptor)) == allocation(observed),
                "ancestor allocation changed")
    for location, (descriptor, before) in FILES.items():
        observed = os.stat(os.path.basename(location),
                           dir_fd=DIRECTORIES[os.path.dirname(location)][0],
                           follow_symlinks=False)
        require(file_identity(before) == file_identity(os.fstat(descriptor))
                == file_identity(observed), "file allocation or bytes changed")


def verify_capsule():
    global PHASE
    PHASE = "capsule-manifest"
    absolute(CAPSULE_ROOT)
    for value in (MANIFEST_SHA256, PROFILE_SHA256, APPROVAL_SHA256):
        require(isinstance(value, str) and TOKEN.fullmatch(value), "invalid compiled digest")
    directory(CAPSULE_ROOT)
    require(stat.S_IMODE(DIRECTORIES[CAPSULE_ROOT][1].st_mode) == 0o700,
            "capsule root must be mode0700")
    manifest_path = CAPSULE_ROOT + "/manifest.json"
    open_file(manifest_path, 0o444, MAX_JSON_BYTES)
    manifest_bytes = inspect_file(manifest_path, expected_hash=MANIFEST_SHA256, capture=True)
    manifest = strict_json(manifest_bytes)
    require(keys(manifest, ("protocol", "newBundleDigest", "profileSha256", "approvalSha256",
                            "directories", "files"))
            and manifest["protocol"] == "easyboost-issue54-capsule-v1"
            and isinstance(manifest["newBundleDigest"], str)
            and TOKEN.fullmatch(manifest["newBundleDigest"])
            and manifest["profileSha256"] == PROFILE_SHA256
            and manifest["approvalSha256"] == APPROVAL_SHA256,
            "manifest contract mismatch")
    require(isinstance(manifest["directories"], list) and 0 < len(manifest["directories"]) <= 128
            and isinstance(manifest["files"], list) and 0 < len(manifest["files"]) <= 1024,
            "manifest inventory bounds invalid")
    names = {}
    for record in manifest["directories"]:
        require(keys(record, ("name", "mode")), "invalid directory record")
        name = relative(record["name"], True)
        require(name not in names and type(record["mode"]) is int
                and record["mode"] == (0o700 if name == "." else 0o555),
                "invalid directory mode or duplicate name")
        names[name] = "directory"
    require(names.get(".") == "directory", "missing capsule root record")
    for name in sorted(names, key=lambda value: (value.count("/"), value)):
        location = CAPSULE_ROOT if name == "." else CAPSULE_ROOT + "/" + name
        directory(location)
        require(stat.S_IMODE(DIRECTORIES[location][1].st_mode) == (0o700 if name == "." else 0o555),
                "capsule directory mode mismatch")
    PHASE = "capsule-closure"
    for record in manifest["files"]:
        require(keys(record, ("name", "bytes", "mode", "sha256")), "invalid file record")
        name = relative(record["name"])
        require(name not in names and name not in ("bootstrap.py", "manifest.json")
                and type(record["mode"]) is int and record["mode"] in (0o444, 0o555)
                and type(record["bytes"]) is int and 0 <= record["bytes"] <= MAX_BYTES
                and isinstance(record["sha256"], str) and TOKEN.fullmatch(record["sha256"]),
                "invalid file fields or duplicate name")
        names[name] = "file"
        location = CAPSULE_ROOT + "/" + name
        open_file(location, record["mode"])
        inspect_file(location, record["bytes"], record["sha256"])
    require(all(names.get(name) == "file" for name in ("entry.mjs", "profile.json", "approval.json")),
            "missing capsule entry, profile or approval")
    names.update({"bootstrap.py": "file", "manifest.json": "file"})
    # This file has an external owner SHA pin, deliberately not a circular self-hash.
    open_file(CAPSULE_ROOT + "/bootstrap.py", 0o444, MAX_JSON_BYTES)
    for name, kind in names.items():
        if name != ".":
            require(names.get(os.path.dirname(name) or ".") == "directory",
                    "manifest lacks a parent directory")
        if kind == "directory":
            location = CAPSULE_ROOT if name == "." else CAPSULE_ROOT + "/" + name
            expected = {os.path.basename(child) for child in names if child != "."
                        and (os.path.dirname(child) or ".") == name}
            require(set(os.listdir(DIRECTORIES[location][0])) == expected,
                    "capsule exact inventory mismatch")
    profile = strict_json(inspect_file(CAPSULE_ROOT + "/profile.json",
                         expected_hash=PROFILE_SHA256, capture=True))
    approval = strict_json(inspect_file(CAPSULE_ROOT + "/approval.json",
                          expected_hash=APPROVAL_SHA256, capture=True))
    recheck_paths()
    return manifest, profile, approval


def assert_pin(identity, record, is_directory=False):
    required = ("path", "dev", "ino", "uid", "gid", "mode")
    if not is_directory:
        required += ("nlink", "bytes", "sha256")
    require(keys(record, required), "invalid approved stat pin")
    for key in ("dev", "ino", "uid", "gid", "mode") + (() if is_directory else ("nlink",)):
        require(isinstance(record[key], str) and DECIMAL.fullmatch(record[key])
                and str(getattr(identity, "st_" + key)) == record[key], "approved stat pin mismatch")
    if not is_directory:
        require(type(record["bytes"]) is int and 0 <= record["bytes"] <= MAX_BYTES
                and record["bytes"] == identity.st_size
                and isinstance(record["sha256"], str) and TOKEN.fullmatch(record["sha256"]),
                "approved file byte pin mismatch")


def verify_approval(profile, approval):
    global PHASE
    PHASE = "installation-approval"
    require(isinstance(approval, dict)
            and approval.get("protocol") == "easyboost-issue54-capsule-approval-v1"
            and approval.get("capsuleRoot") == CAPSULE_ROOT,
            "approval protocol or capsule mismatch")
    install_root = absolute(approval.get("installRoot"))
    require(CAPSULE_ROOT != install_root and not CAPSULE_ROOT.startswith(install_root + "/"),
            "repair capsule must be outside installation")
    old_digest = approval.get("oldBundleDigest")
    require(isinstance(old_digest, str) and TOKEN.fullmatch(old_digest), "invalid old bundle digest")
    command_path = approval.get("commandPath")
    require(isinstance(command_path, str) and 0 < len(command_path) < 4096
            and all(absolute(item) for item in command_path.split(":")), "invalid approved PATH")
    require(isinstance(profile, dict) and isinstance(profile.get("continuationProfile"), dict),
            "missing original continuation profile")
    continuation = profile["continuationProfile"]
    absolute(continuation.get("appDirectory"))
    absolute(continuation.get("lockDirectory"))
    pins = approval.get("directories")
    require(isinstance(pins, list) and 0 < len(pins) <= 128, "invalid approved ancestor inventory")
    approved_directories = set()
    for record in pins:
        require(isinstance(record, dict), "invalid approved ancestor pin")
        location = absolute(record.get("path"))
        require(location not in approved_directories, "duplicate approved ancestor")
        approved_directories.add(location)
        directory(location)
        assert_pin(DIRECTORIES[location][1], record, True)
    for name, mode in (("current", 0o444), ("maintenance", 0o600),
                       ("node", 0o555), ("nodeManifest", 0o444)):
        record = approval.get(name)
        require(isinstance(record, dict), "missing approved file pin")
        location = absolute(record.get("path"))
        ancestor = os.path.dirname(location)
        while True:
            require(ancestor in approved_directories, "approved ancestor inventory incomplete")
            if ancestor == "/":
                break
            ancestor = os.path.dirname(ancestor)
        open_file(location, mode, MAX_BYTES if name == "node" else MAX_JSON_BYTES)
        assert_pin(FILES[location][1], record)
        inspect_file(location, record["bytes"], record["sha256"])
    require(approval["current"]["path"] == install_root + "/current"
            and approval["maintenance"]["path"] == install_root + "/maintenance.lock"
            and os.path.basename(approval["node"]["path"]) == "node"
            and approval["nodeManifest"]["path"]
                == os.path.dirname(approval["node"]["path"]) + "/node-authority.json",
            "approved installation file locations mismatch")
    require(inspect_file(approval["current"]["path"], capture=True) == (old_digest + "\n").encode(),
            "current pointer is not the original old bundle")
    lock_bytes = json_bytes({"installRoot": install_root,
        "protocol": "easyboost-staging-quiescent-maintenance-lock-v1"})
    require(inspect_file(approval["maintenance"]["path"], capture=True) == lock_bytes,
            "maintenance lock canonical bytes mismatch")
    node_bytes = json_bytes({"bytes": approval["node"]["bytes"],
        "digest": approval["node"]["sha256"], "executable": "node",
        "protocol": "easyboost-staging-node-authority-v1"})
    require(inspect_file(approval["nodeManifest"]["path"], capture=True) == node_bytes,
            "private Node manifest canonical bytes mismatch")
    recheck_paths()
    return lock_bytes


def handoff(manifest, profile, approval):
    global PHASE
    lock_bytes = verify_approval(profile, approval)
    PHASE = "maintenance-flock"
    maintenance_fd = FILES[approval["maintenance"]["path"]][0]
    fcntl.flock(maintenance_fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
    recheck_paths()
    # The entire immutable closure is rehashed after the exclusive kernel lease.
    # No helper or adapter is imported, and no control root is bound, in Python.
    repeated = verify_capsule()
    require(repeated == (manifest, profile, approval), "authenticated capsule changed")
    verify_approval(profile, approval)
    PHASE = "node-exec"
    environment = {
        "PATH": approval["commandPath"], "LC_ALL": "C", "TMPDIR": "/tmp",
        "STAGING_APP_DIR": profile["continuationProfile"]["appDirectory"],
        "EASYBOOST_HOST_OPERATION_LOCK_DIR": profile["continuationProfile"]["lockDirectory"],
        "EASYBOOST_STAGING_QUIESCENT_MAINTENANCE":
            "easyboost-staging-quiescent-maintenance-v1:8:" + hashlib.sha256(lock_bytes).hexdigest(),
        "EASYBOOST_STAGING_NODE_AUTHORITY":
            "easyboost-staging-node-authority-v1:9:" + str(os.getpid()) + ":" + approval["node"]["sha256"],
    }
    recheck_paths()
    for target, source in ((7, FILES[CAPSULE_ROOT + "/manifest.json"][0]),
                           (8, maintenance_fd), (9, FILES[approval["node"]["path"]][0])):
        os.dup2(source, target, inheritable=True)
        require(file_identity(os.fstat(source)) == file_identity(os.fstat(target)),
                "handoff descriptor identity mismatch")
        os.lseek(target, 0, os.SEEK_SET)
    os.execve("/proc/self/fd/9", [approval["node"]["path"], CAPSULE_ROOT + "/entry.mjs"], environment)


def main():
    require(sys.platform == "linux" and os.getuid() == os.geteuid() == 0
            and os.getgid() == os.getegid() == 0, "Linux root identity required")
    require(sys.flags.isolated == 1 and sys.flags.no_site == 1 and len(sys.argv) == 1,
            "Python -I -S and zero runtime arguments required")
    handoff(*verify_capsule())


try:
    main()
except Exception as error:
    print(json.dumps({"kind": "issue54-capsule-bootstrap-refused", "phase": PHASE,
                      "message": str(error)}, separators=(",", ":")), file=sys.stderr)
    sys.exit(125)
