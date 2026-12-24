/*
 * 0prompt.exe: small Windows launcher for the portable build.
 * Runs node.exe from its own folder with dist\cli.js and passes every argument and the exit code.
 * Build: zig cc -target x86_64-windows-gnu -O2 -static -o 0prompt.exe packaging/launcher.c -lshell32
 */
#include <windows.h>
#include <shellapi.h>
#include <stdio.h>
#include <wchar.h>

#define CMD_MAX 32767

static void put(wchar_t *buf, size_t *len, const wchar_t *s) {
  while (*s && *len < CMD_MAX - 1) buf[(*len)++] = *s++;
  buf[*len] = 0;
}

/* Quote one argument the way the Microsoft C runtime parses it. */
static void put_arg(wchar_t *buf, size_t *len, const wchar_t *arg) {
  int need = (*arg == 0);
  for (const wchar_t *p = arg; *p; p++)
    if (*p == L' ' || *p == L'\t' || *p == L'"') { need = 1; break; }
  if (*len && *len < CMD_MAX - 2) buf[(*len)++] = L' ';
  if (!need) { put(buf, len, arg); return; }
  if (*len < CMD_MAX - 1) buf[(*len)++] = L'"';
  size_t slashes = 0;
  for (const wchar_t *p = arg; ; p++) {
    if (*p == L'\\') { slashes++; continue; }
    if (*p == L'"') {
      for (size_t i = 0; i < slashes * 2 + 1; i++) put(buf, len, L"\\");
      put(buf, len, L"\"");
    } else if (*p == 0) {
      for (size_t i = 0; i < slashes * 2; i++) put(buf, len, L"\\");
      break;
    } else {
      for (size_t i = 0; i < slashes; i++) put(buf, len, L"\\");
      wchar_t ch[2] = { *p, 0 };
      put(buf, len, ch);
    }
    slashes = 0;
  }
  if (*len < CMD_MAX - 1) buf[(*len)++] = L'"';
  buf[*len] = 0;
}

int main(void) {
  wchar_t dir[MAX_PATH];
  DWORD n = GetModuleFileNameW(NULL, dir, MAX_PATH);
  if (n == 0 || n >= MAX_PATH) { fwprintf(stderr, L"0prompt: cannot find its own folder\n"); return 1; }
  wchar_t *slash = wcsrchr(dir, L'\\');
  if (!slash) { fwprintf(stderr, L"0prompt: bad path\n"); return 1; }
  *slash = 0;

  wchar_t node[MAX_PATH], cli[MAX_PATH];
  _snwprintf(node, MAX_PATH, L"%ls\\node.exe", dir); node[MAX_PATH - 1] = 0;
  _snwprintf(cli, MAX_PATH, L"%ls\\dist\\cli.js", dir); cli[MAX_PATH - 1] = 0;
  if (GetFileAttributesW(node) == INVALID_FILE_ATTRIBUTES) {
    fwprintf(stderr, L"0prompt: node.exe was not found next to 0prompt.exe (%ls)\n", node);
    return 1;
  }
  if (GetFileAttributesW(cli) == INVALID_FILE_ATTRIBUTES) {
    fwprintf(stderr, L"0prompt: dist\\cli.js was not found (%ls). Build it with: npm run build\n", cli);
    return 1;
  }

  int argc = 0;
  LPWSTR *argv = CommandLineToArgvW(GetCommandLineW(), &argc);
  static wchar_t cmd[CMD_MAX];
  size_t len = 0;
  put(cmd, &len, L"\"");
  put(cmd, &len, cli);
  put(cmd, &len, L"\"");
  for (int i = 1; argv && i < argc; i++) put_arg(cmd, &len, argv[i]);
  if (argv) LocalFree(argv);

  STARTUPINFOW si;
  PROCESS_INFORMATION pi;
  ZeroMemory(&si, sizeof(si));
  si.cb = sizeof(si);
  ZeroMemory(&pi, sizeof(pi));
  if (!CreateProcessW(node, cmd, NULL, NULL, TRUE, 0, NULL, NULL, &si, &pi)) {
    fwprintf(stderr, L"0prompt: failed to start node.exe (error %lu)\n", GetLastError());
    return 1;
  }
  WaitForSingleObject(pi.hProcess, INFINITE);
  DWORD code = 1;
  GetExitCodeProcess(pi.hProcess, &code);
  CloseHandle(pi.hProcess);
  CloseHandle(pi.hThread);
  return (int)code;
}
