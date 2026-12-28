import type { NextFunction, Request, RequestHandler, Response } from "express";
import multer from "multer";

/**
 * Single-file multipart upload (form field "file") held in memory.
 * Oversized files → 413, other multer errors (e.g. multiple files) → 400.
 */
export function createSingleFileUpload(maxBytes: number, maxLabel: string): RequestHandler {
  const uploader = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxBytes, files: 1 },
  }).single("file");

  return (req: Request, res: Response, next: NextFunction): void => {
    uploader(req, res, (err: unknown) => {
      if (!err) {
        next();
        return;
      }
      if (err instanceof multer.MulterError) {
        if (err.code === "LIMIT_FILE_SIZE") {
          res.status(413).json({ error: `File exceeds the maximum allowed size of ${maxLabel}` });
          return;
        }
        res.status(400).json({ error: err.message });
        return;
      }
      next(err);
    });
  };
}
