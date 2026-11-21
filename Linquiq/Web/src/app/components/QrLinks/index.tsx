"use client";
import { useEffect, useState } from "react";
import { Alert, Box, Button, CircularProgress, Typography } from "@mui/material";
import { extractQrLinks } from "@/lib/client/extractQrLinks";
import { qrWarningText, type QrLink } from "@/lib/client/qrLinks";

type ScanState =
  | { status: "idle" }
  | { status: "scanning" }
  | { status: "done"; links: QrLink[] }
  | { status: "error"; message: string };

export const QrLinks = ({ imageSrc }: { imageSrc: string }) => {
  const [state, setState] = useState<ScanState>({ status: "idle" });
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    setState({ status: "idle" });
  }, [imageSrc]);

  const scan = async () => {
    setState({ status: "scanning" });
    try {
      const links = await extractQrLinks(imageSrc);
      setState((prev) => (prev.status === "scanning" ? { status: "done", links } : prev));
    } catch (e) {
      const message = e instanceof Error ? e.message : "Could not scan this image.";
      setState((prev) => (prev.status === "scanning" ? { status: "error", message } : prev));
    }
  };

  const copy = async (raw: string) => {
    try {
      await navigator.clipboard.writeText(raw);
      setCopied(raw);
      setTimeout(() => setCopied((c) => (c === raw ? null : c)), 1500);
    } catch {
      
    }
  };

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
      <Button
        variant="contained"
        onClick={scan}
        disabled={state.status === "scanning"}
        sx={{ width: "fit-content" }}
      >
        {state.status === "scanning" ? "Scanning…" : "Scan QR code"}
      </Button>

      {state.status === "scanning" && <CircularProgress size={20} />}
      {state.status === "error" && <Alert severity="error">{state.message}</Alert>}
      {state.status === "done" && state.links.length === 0 && (
        <Typography variant="body2" color="text.secondary">
          No QR code found in this image.
        </Typography>
      )}

      {state.status === "done" &&
        state.links.map((link, i) => (
          <Box
            key={`${i}-${link.raw}`}
            sx={{ p: 1.5, border: "1px solid rgba(128,128,128,0.4)", borderRadius: 1 }}
          >
            {link.kind === "web" && <Typography variant="subtitle2">{link.host}</Typography>}
            {link.kind === "unsafe" && (
              <Typography variant="body2" color="error">
                Unsafe link type ({link.scheme}:) – not openable
              </Typography>
            )}
            {link.warnings.map((w) => (
              <Typography key={w} variant="caption" color="error" sx={{ display: "block" }}>
                ⚠ {qrWarningText(w)}
              </Typography>
            ))}
            <Typography variant="body2" sx={{ wordBreak: "break-all", mt: 0.5 }}>
              {link.raw}
            </Typography>
            <Box sx={{ display: "flex", gap: 1, mt: 1 }}>
              {link.kind === "web" && link.url && (
                <Button
                  size="small"
                  component="a"
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                >
                  Open
                </Button>
              )}
              <Button size="small" onClick={() => copy(link.raw)}>
                {copied === link.raw ? "Copied" : "Copy"}
              </Button>
            </Box>
          </Box>
        ))}
    </Box>
  );
};