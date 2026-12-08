# Linux FLOCK recorder PID 0 — primary-source findings

Date: 2026-09-09. Scope: read-only source research; no runtime probe, product edit, deployment, or external application call was performed by this researcher. The parent reported Docker VM kernel `5.15.167.4-microsoft-standard-WSL2`; kernel references below use the matching official Microsoft tag `linux-msft-wsl-5.15.167.4`. The util-linux reference is v2.41.1, not a claim about the installed utility version.

## Kernel evidence

`FLOCK` recorder PID `0` does **not** imply an unlocked descriptor. `flock_make_lock` associates the lock with `filp`, recording the caller's TGID separately. `lock_get_status` explicitly explains zero after recorder death/PID removal or namespace invisibility. `locks_translate_pid` uses the proc mount's PID namespace; its initial-namespace branch preserves the saved PID. [Lock creation](https://github.com/microsoft/WSL2-Linux-Kernel/blob/linux-msft-wsl-5.15.167.4/fs/locks.c#L483-L506), [PID translation](https://github.com/microsoft/WSL2-Linux-Kernel/blob/linux-msft-wsl-5.15.167.4/fs/locks.c#L2135-L2156), [status formatting](https://github.com/microsoft/WSL2-Linux-Kernel/blob/linux-msft-wsl-5.15.167.4/fs/locks.c#L2645-L2720).

`__show_fd_locks` only prints records matching the descriptor's `filp` and compatible owner; it does not discard PID zero. By contrast, `/proc/locks` filters translated zero. Thus absence from the latter need not contradict a held lock in `fdinfo`. [Descriptor and global lock output](https://github.com/microsoft/WSL2-Linux-Kernel/blob/linux-msft-wsl-5.15.167.4/fs/locks.c#L2738-L2814).

`free_pid` removes namespace PID mappings; `find_pid_ns` searches them; `pid_nr_ns` returns zero for a missing PID or incompatible namespace. This supports the expired-recorder mechanism without implying unlock. [PID lifecycle](https://github.com/microsoft/WSL2-Linux-Kernel/blob/linux-msft-wsl-5.15.167.4/kernel/pid.c#L118-L147), [lookup](https://github.com/microsoft/WSL2-Linux-Kernel/blob/linux-msft-wsl-5.15.167.4/kernel/pid.c#L289-L293), [translation](https://github.com/microsoft/WSL2-Linux-Kernel/blob/linux-msft-wsl-5.15.167.4/kernel/pid.c#L442-L454).

## Why the child can exit while the lock remains

Linux documents `flock()` locks as belonging to an open file description. Descriptors duplicated by `fork()` or `dup()` share that lock; release occurs through explicit unlock or closure of every duplicate. Locks survive `execve()`. An independently opened descriptor is a separate lock participant. [Linux man-pages flock(2), DESCRIPTION](https://man7.org/linux/man-pages/man2/flock.2.html#DESCRIPTION).

In util-linux's descriptor-only form, `flock -n 8` uses existing fd 8, requests the default exclusive lock with `LOCK_NB`, and returns success without an explicit unlock. Therefore, when the parent retains its inherited shared description, successful completion of the helper is compatible with continued exclusion. [util-linux v2.41.1 flock implementation](https://github.com/util-linux/util-linux/blob/v2.41.1/sys-utils/flock.c#L167-L439).

The default nonblocking conflict exit status is `1`. A competing **independently opened** descriptor failing this way corroborates exclusion at that instant; a command form can also return its child's exit status, so that form requires distinguishing lock failure from child failure. [util-linux flock(1), OPTIONS and EXIT STATUS](https://man7.org/linux/man-pages/man1/flock.1.html#EXIT_STATUS).

## Compatibility and security conclusion

Inference: admitting exact recorder token `0` is justified **while retaining the complete descriptor proof**: exact `FLOCK ADVISORY WRITE` shape, unblocked record, device/inode match, whole-file range. Positive recorder PID is not current-process authentication. Docker `--pid=host` does not alone establish which proc namespace produced the observation; the initial-namespace exception prevents claiming an exact cause from that flag. [Lock implementation](https://github.com/microsoft/WSL2-Linux-Kernel/blob/linux-msft-wsl-5.15.167.4/fs/locks.c#L2135-L2156).

Keep pathname/descriptor identity, owner/mode, canonical bytes/digest, process start-time, and repeated live checks as independent application requirements. `fdinfo` resolves the descriptor to a referenced file while producing its output; it is an observation, not a future guarantee. A shared descriptor holder can later unlock or convert its lock. Advisory locks do not constrain noncooperating writers. [Matching-kernel fdinfo implementation](https://github.com/microsoft/WSL2-Linux-Kernel/blob/linux-msft-wsl-5.15.167.4/fs/proc/fd.c#L20-L69), [flock(2), DESCRIPTION and NOTES](https://man7.org/linux/man-pages/man2/flock.2.html).

`OFDLCK` and `FLOCK` remain distinct record types; the man-page explanation of PID `-1` is specifically for `OFDLCK` and is not grounds to admit that class here. [Linux man-pages proc_locks(5)](https://man7.org/linux/man-pages/man5/proc_locks.5.html#DESCRIPTION).
