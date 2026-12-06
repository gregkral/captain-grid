"""A process's [[engine memory]] now and at its peak, by pid, as its OS's own task manager
counts it (ADR-0098).

One counter per OS, each the one that agrees with what a user opens to check:

- macOS: ``phys_footprint``, what Activity Monitor shows, from ``proc_pid_rusage``.
- Linux: ``VmRSS`` from ``/proc/<pid>/status``, the resident memory ``top`` shows.
- Windows: ``PrivateWorkingSetSize``, Task Manager's default *Memory* column, from
  ``GetProcessMemoryInfo``; on Windows older than 10 1809, which does not fill it,
  ``PrivateUsage``, the private bytes, which can be higher.

The peak is each OS's own high-water mark of the same counter, where the OS keeps one:
the lifetime peak footprint on macOS, ``VmHWM`` on Linux, and the peak private bytes
(``PeakPagefileUsage``) on Windows.

While a workbook's child converts it (ADR-0088), the engine memory is the engine's and
the child's: the workbook process tells this module the child's pid while the child
lives, and ``with_children`` adds what each one holds. A child that is gone by the time
it is read is counted as nothing.

The calls go through ctypes and ``/proc``, with no new dependency. On any other
system, or when the call fails (the process is gone, or the OS refuses), the answer
is ``None``, and the engine then reports no memory.
"""

import ctypes
import os
import sys
import threading
from collections.abc import Iterator
from contextlib import contextmanager

_RUSAGE_INFO_V4 = 4
"""The flavour of ``proc_pid_rusage`` that is asked: ``struct rusage_info_v4``, the first
with the peak footprint."""

_FOOTPRINT = 2 + 7
"""Where ``ri_phys_footprint`` is in ``struct rusage_info_v4``, in 64-bit words: after the
two of the uuid, the 8th field."""

_PEAK_FOOTPRINT = 2 + 28
"""Where ``ri_lifetime_max_phys_footprint`` is in ``struct rusage_info_v4``: the 18 fields
of ``_v2``, the 9 that ``_v3`` adds, then ``ri_logical_writes``, then it."""

_PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
"""The least access ``GetProcessMemoryInfo`` needs to a process."""


_children: set[int] = set()
"""The pids of the engine's children that live now, which its engine memory counts."""

_guarded = threading.Lock()
"""Held while ``_children`` changes or is read: the sampler reads it from its own thread."""


@contextmanager
def counted(pid: int) -> Iterator[None]:
    """Count child ``pid`` in the engine memory until the block ends, however it ends."""
    with _guarded:
        _children.add(pid)
    try:
        yield
    finally:
        with _guarded:
            _children.discard(pid)


def with_children() -> int | None:
    """The memory this process and every child of it ``counted`` now hold, in bytes, or
    ``None`` where this process's own memory cannot be read."""
    own = engine_memory(os.getpid())
    if own is None:
        return None
    with _guarded:
        children = tuple(_children)
    return own + sum(engine_memory(child) or 0 for child in children)


def engine_memory(pid: int) -> int | None:
    """The memory process ``pid`` holds now, in bytes, or ``None`` where it cannot be read."""
    return _read(pid, peak=False)


def engine_peak(pid: int) -> int | None:
    """The most memory process ``pid`` has held since it started, in bytes, as its OS keeps
    it, or ``None`` where it cannot be read."""
    return _read(pid, peak=True)


def _read(pid: int, *, peak: bool) -> int | None:
    try:
        if sys.platform == "darwin":
            return _footprint(pid, peak)
        if sys.platform == "linux":
            return _resident(pid, peak)
        if sys.platform == "win32":
            return _private_working_set(pid, peak)
    except OSError, ValueError, ctypes.ArgumentError:
        # The process is gone, the OS refused, or it wrote what was not expected.
        return None
    return None


def _footprint(pid: int, peak: bool) -> int | None:
    # Room for the whole struct, which is fewer than 64 words.
    info = (ctypes.c_uint64 * 64)()
    system = ctypes.CDLL("/usr/lib/libSystem.B.dylib", use_errno=True)
    if system.proc_pid_rusage(pid, _RUSAGE_INFO_V4, ctypes.byref(info)) != 0:
        return None
    return info[_PEAK_FOOTPRINT if peak else _FOOTPRINT]


def _resident(pid: int, peak: bool) -> int | None:
    field = "VmHWM:" if peak else "VmRSS:"
    with open(f"/proc/{pid}/status", encoding="ascii") as status:
        for line in status:
            if line.startswith(field):
                # The kernel writes it in kB, which are kibibytes.
                return int(line.split()[1]) * 1024
    return None


if sys.platform == "win32":
    from ctypes import wintypes

    class _Counters(ctypes.Structure):
        """``PROCESS_MEMORY_COUNTERS_EX2``: ``PROCESS_MEMORY_COUNTERS_EX`` and two more fields."""

        _fields_ = (
            ("cb", wintypes.DWORD),
            ("PageFaultCount", wintypes.DWORD),
            ("PeakWorkingSetSize", ctypes.c_size_t),
            ("WorkingSetSize", ctypes.c_size_t),
            ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
            ("QuotaPagedPoolUsage", ctypes.c_size_t),
            ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
            ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
            ("PagefileUsage", ctypes.c_size_t),
            ("PeakPagefileUsage", ctypes.c_size_t),
            ("PrivateUsage", ctypes.c_size_t),
            ("PrivateWorkingSetSize", ctypes.c_size_t),
            ("SharedCommitUsage", ctypes.c_size_t),
        )

    _EX_SIZE = _Counters.PrivateWorkingSetSize.offset
    """The size of ``PROCESS_MEMORY_COUNTERS_EX``: it ends where ``_EX2``'s new fields begin."""

    def _private_working_set(pid: int, peak: bool) -> int | None:
        kernel = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel.OpenProcess.argtypes = (wintypes.DWORD, wintypes.BOOL, wintypes.DWORD)
        kernel.OpenProcess.restype = wintypes.HANDLE
        kernel.K32GetProcessMemoryInfo.argtypes = (
            wintypes.HANDLE,
            ctypes.POINTER(_Counters),
            wintypes.DWORD,
        )
        kernel.K32GetProcessMemoryInfo.restype = wintypes.BOOL
        kernel.CloseHandle.argtypes = (wintypes.HANDLE,)
        handle = kernel.OpenProcess(_PROCESS_QUERY_LIMITED_INFORMATION, False, pid)
        if not handle:
            return None
        try:
            counters = _Counters()
            # The newer struct first; a Windows that does not know its size refuses
            # it or leaves its new fields at zero, and then the older one is asked.
            for size in (ctypes.sizeof(_Counters), _EX_SIZE):
                counters.cb = size
                if kernel.K32GetProcessMemoryInfo(handle, ctypes.byref(counters), size):
                    if peak:
                        # The peak private bytes: Windows keeps no peak of the private
                        # working set, and this one is never below it.
                        return counters.PeakPagefileUsage
                    return counters.PrivateWorkingSetSize or counters.PrivateUsage
            return None
        finally:
            kernel.CloseHandle(handle)
