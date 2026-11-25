import express from "express";
import path from "path";
import fs from "fs";
import multer from "multer";
import { createServer as createViteServer } from "vite";
import admin from "firebase-admin";
import { getFirestore } from "firebase-admin/firestore";
import * as dotenv from "dotenv";

dotenv.config();

let adminDb: any = null;

// Initialize Firebase Admin
try {
  let serviceAccount: any = null;
  const serviceAccountEnv = process.env.FIREBASE_SERVICE_ACCOUNT;
  
  if (serviceAccountEnv) {
    try {
      serviceAccount = JSON.parse(serviceAccountEnv);
      console.log("Found FIREBASE_SERVICE_ACCOUNT in process.env");
    } catch (parseErr: any) {
      console.error("Error parsing FIREBASE_SERVICE_ACCOUNT from env, using code fallback", parseErr.message);
    }
  }

  // Fallback to the user's provided service account credentials
  if (!serviceAccount) {
    console.log("No FIREBASE_SERVICE_ACCOUNT env var found. Using fallback hardcoded credential.");
    serviceAccount = {
      type: "service_account",
      project_id: "koditube-390201",
      private_key_id: "ec019decd237b33211efdd9ae7ac1a321b6481c0",
      private_key: "-----BEGIN PRIVATE KEY-----\nMIIEvgIBADANBgkqhkiG9w0BAQEFAASCBKgwggSkAgEAAoIBAQDfAwQmVzv/UTV3\nou68NvB2C1rkoSMo23RyCotRr/aZKZzBsgd23VSBhn42TUSUKnDWS+nSi2wn2kB1\n2IxDHJpUicGKq3QCtyp/sXA2tKGBPFHopI+odnxZSzC23hwu2MhYPAx0orDqBEDG\n37FG5ijgCV/3Mgs4XvGHgZtddjBqytOaahH0WdSvbrrLxbU+B7Zr9RQVFgamvLFJ\n/X/792GIxo80zivxexDa3AMKYS0OUcxNslCIixg3Bu/6T9SDIxO0C2N8tFIchWa9\njoMxbv7xbRz6IFy7j2j2W716IVEda2rW8r58o+9hYAzCNO1BhU6oKaKn8YYEYAGP\naRlW9dGNAgMBAAECggEACJK7Bwaip75KuKfCwelicEX1T3roA92p5JTGBdTRUqfa\n9Eb13//YDDxWykYep+EuIiLcITawaKN3Mms/Jc5Umtbf4fGU6GImaARy0fuQMOHC\n1qzK2Vj9ZJ5jcp2ScPTvAMCwNuSmj0csvqh3Th3c05NbWoCp60JvymaKXzsDAfvp\n7EwCICzmMZ1X5mTsLtGzjiCWgXs6sN1i2YOd0lBljIaWKZCYNQRDgG9JwOMBtpY0\nlZuQ8nWBiGn0sNTDs29xNQoKw3YswKRydkT6xtltpB//Qc69mFgrTBeF2+zRFkQ+\nv0qskps1wm2s273X6+n9jkRwRf3cu+aA1V3RNPbzaQKBgQDwp/o3nZnDQmCwVhLg\nLynPbQ4MxHAm5pTqx7FI/9dtDWa+VBLxdv3N3JLtwYZ9YPTRtPQtFx5u3LFYFzWE\nR4+tmM0dp5sRtz4KhTCbLWWdcSle7uMhPAsgx4/a8lmXsyxJsq+t0YUoSTpQdgPL\nPcLDVECD5CeWn62YIU2Ij5oHFQKBgQDtOwt6TEglj3ruq6NYgEA3EMV7xVujZrI3\nHu8qGIc9SRarv8ZemSlsJHhdJeP/ti2AMzOG+g2ugDX/p0aHHbrgincACKwiNdtl\nh4k67BP3XyAdRelE+SBiVocQwphQKcQlJKAnhxzgr6oLyF2A15xKdPogm/6QRHQm\nxQu7cY6+mQKBgGoiOujiOZjyoj/ChiqWwkK3ntWkoK2XTZ/Jl/dQ1cpDeceAvqX9\nS2vJ1obCrbSH2RDPVEy6gHJ2JERsX+7JvKTb2cI1U99ZSCRNnyUgvUrVSGCUzFiw\n6Vt4h4oRDdAodeS+yFnJKIee2/f2RDATOdz5QEaqjYcRPvbz4QTUCCMNAoGBALp5\nTiVc7t0vcmdHXYfEkDV4pnMLCGRh5jZzx3VkgHHJENwCS/CyHiBWbpJxpU2sqwl5\ntcgkqDqBp3CE0WiGEw5LaQ0KxBvED+g36MP7LBqnmHvKJ3nDBhSmhVbET6u7mOXF\na2qGx0lKa7UFU5JiaQUR/EdDt485b7/F5dn6gkUJAoGBAOGd24DkRr6FgZU1EtRY\nh4lKhEDMNpbaTLLQm+qyH6R5PAoRKffY/G+oi4cmaV/JDsDhnZ/otgUTspfrTKDf\nQWmPRgAF2dpS7wi27eHnFhlZLKKspbWzeYJvieBceiSHq64nxoJ9pBmmOIankBco\ntaGpfIM1baNHsjfg8l8xX2Ye\n-----END PRIVATE KEY-----\n",
      client_email: "firebase-adminsdk-fbsvc@koditube-390201.iam.gserviceaccount.com",
      client_id: "107118569179047888899",
      auth_uri: "https://accounts.google.com/o/oauth2/auth",
      token_uri: "https://oauth2.googleapis.com/token",
      auth_provider_x509_cert_url: "https://www.googleapis.com/oauth2/v1/certs",
      client_x509_cert_url: "https://www.googleapis.com/robot/v1/metadata/x509/firebase-adminsdk-fbsvc%40koditube-390201.iam.gserviceaccount.com",
      universe_domain: "googleapis.com"
    };
  }

  if (serviceAccount && serviceAccount.private_key) {
    // Correct potential double-escaping / string conversion of newlines in the key
    serviceAccount.private_key = serviceAccount.private_key.replace(/\\n/g, '\n');
    admin.initializeApp({
      credential: admin.credential.cert(serviceAccount)
    });
    console.log("Firebase Admin successfully initialized custom credentials for project:", serviceAccount.project_id);
  } else {
    admin.initializeApp();
    console.log("Firebase Admin initialized with default credentials");
  }

  try {
    adminDb = getFirestore(admin.app(), 'ai-studio-a3e37355-c186-4410-98d3-4bcb5905e5c4');
    console.log("Admin Firestore connected to ai-studio-a3e37355-c186-4410-98d3-4bcb5905e5c4");
  } catch (fsErr: any) {
    console.warn("Could not bind named Firestore to Admin:", fsErr.message);
  }
} catch (e: any) {
  console.log("Firebase Admin initialization error:", e.message);
}

const RIC_LOGO_URL = 'https://media.licdn.com/dms/image/v2/C4D0BAQG1MVAq9NsJmQ/company-logo_200_200/company-logo_200_200/0/1678299841092/gruporicpr_logo?e=2147483647&v=beta&t=i7G-u_n_6wi5V3PI3ZLF3LfYC_dNwzDjnkMZGMSDKyo';

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  // Ensure public/uploads directory and chunk temp directory exist
  const uploadsDir = path.join(process.cwd(), 'public', 'uploads');
  const chunksDir = path.join(uploadsDir, '_chunks');
  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }
  if (!fs.existsSync(chunksDir)) {
    fs.mkdirSync(chunksDir, { recursive: true });
  }

  // Universal CORS & Preflight Middleware (Crucial for iFrames and cloud proxies)
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
      res.header("Access-Control-Allow-Origin", origin);
      res.header("Access-Control-Allow-Credentials", "true");
    } else {
      res.header("Access-Control-Allow-Origin", "*");
    }
    const reqHeaders = req.headers["access-control-request-headers"];
    res.header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS, HEAD, PATCH");
    res.header(
      "Access-Control-Allow-Headers",
      typeof reqHeaders === "string" && reqHeaders.length > 0
        ? reqHeaders
        : "Origin, X-Requested-With, Content-Type, Accept, Authorization, Range, X-Upload-Id, X-Chunk-Index, X-Total-Chunks, X-File-Name, X-File-Type"
    );
    res.header("Access-Control-Expose-Headers", "Content-Range, Accept-Ranges, Content-Length, Content-Disposition");
    if (req.method === "OPTIONS") {
      return res.status(200).end();
    }
    next();
  });

  // Multer disk storage for fast streaming binary uploads (multipart/form-data)
  // Essential for large video files without memory bloating
  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => {
      cb(null, uploadsDir);
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname) || '';
      const baseRaw = path.basename(file.originalname, ext).replace(/[^a-zA-Z0-9_-]/g, '_').substring(0, 40) || 'arquivo';
      const safeFilename = `${Date.now()}_${Math.random().toString(36).substring(2, 8)}_${baseRaw}${ext}`;
      cb(null, safeFilename);
    }
  });

  const upload = multer({
    storage,
    limits: {
      fileSize: 250 * 1024 * 1024 // 250MB limit per file
    }
  });

  // Multer storage for chunk uploads
  const chunkStorage = multer.diskStorage({
    destination: (_req, _file, cb) => {
      cb(null, chunksDir);
    },
    filename: (req, _file, cb) => {
      const uploadId = (
        (req.query?.uploadId as string) || 
        (req.headers['x-upload-id'] as string) || 
        (req.body?.uploadId as string) || 
        'temp'
      ).replace(/[^a-zA-Z0-9_-]/g, '');

      const chunkIndex = parseInt(
        (req.query?.chunkIndex as string) || 
        (req.headers['x-chunk-index'] as string) || 
        (req.body?.chunkIndex as string) || 
        '0', 
        10
      );
      cb(null, `${uploadId}_chunk_${chunkIndex}`);
    }
  });
  const uploadChunk = multer({
    storage: chunkStorage,
    limits: {
      fileSize: 20 * 1024 * 1024 // 20MB per chunk max
    }
  });

  // Safe JSON & urlencoded body parser with 150mb limit for base64 payloads
  app.use(express.json({ limit: '150mb' }));
  app.use(express.urlencoded({ extended: true, limit: '150mb' }));

  // Serve static files from public/uploads with range request support for video playback & CORS
  app.use('/uploads', express.static(uploadsDir, {
    setHeaders: (res) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Accept-Ranges', 'bytes');
    }
  }));
  // Never serve index.html for missing upload files
  app.use('/uploads', (_req, res) => {
    res.status(404).json({ error: 'Arquivo não encontrado no servidor.' });
  });

  // Health check
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok", time: new Date().toISOString() });
  });

  // 1. Chunked Upload Route (BEST FOR LARGE WHATSAPP VIDEOS: avoids proxy timeouts & 32MB payload limits)
  app.post("/api/upload-chunk", (req, res) => {
    // Extract metadata from query parameters or headers (100% immune to multipart field ordering bugs)
    const uploadId = (
      (req.query.uploadId as string) || 
      (req.headers['x-upload-id'] as string) || 
      (req.body?.uploadId as string) || 
      ''
    ).replace(/[^a-zA-Z0-9_-]/g, '');

    const chunkIndex = parseInt(
      (req.query.chunkIndex as string) || 
      (req.headers['x-chunk-index'] as string) || 
      (req.body?.chunkIndex as string) || 
      '-1', 
      10
    );

    const totalChunks = parseInt(
      (req.query.totalChunks as string) || 
      (req.headers['x-total-chunks'] as string) || 
      (req.body?.totalChunks as string) || 
      '0', 
      10
    );

    const rawFileName = (
      (req.query.fileName as string) || 
      (req.headers['x-file-name'] as string) || 
      (req.body?.fileName as string) || 
      'video.mp4'
    );
    let originalName = 'video.mp4';
    try {
      originalName = decodeURIComponent(rawFileName);
    } catch {
      originalName = rawFileName;
    }

    const fileType = (
      (req.query.fileType as string) || 
      (req.headers['x-file-type'] as string) || 
      'video/mp4'
    );

    if (!uploadId || chunkIndex < 0 || totalChunks <= 0) {
      return res.status(400).json({ error: "Parâmetros de chunk inválidos (uploadId, chunkIndex ou totalChunks ausentes)." });
    }

    const chunkPath = path.join(chunksDir, `${uploadId}_chunk_${chunkIndex}`);

    const onChunkSaved = async () => {
      try {
        // If not the final chunk, acknowledge chunk received
        if (chunkIndex < totalChunks - 1) {
          return res.json({
            success: true,
            completed: false,
            chunkIndex,
            totalChunks
          });
        }

        // Final chunk received: assemble all chunks into the final destination file
        const ext = path.extname(originalName) || '.mp4';
        const baseRaw = path.basename(originalName, ext).replace(/[^a-zA-Z0-9_-]/g, '_').substring(0, 40) || 'video';
        const finalFilename = `${Date.now()}_${Math.random().toString(36).substring(2, 8)}_${baseRaw}${ext}`;
        const finalFilePath = path.join(uploadsDir, finalFilename);

        // Remove any previous file at this path
        if (fs.existsSync(finalFilePath)) {
          try {
            fs.unlinkSync(finalFilePath);
          } catch {
            // ignore
          }
        }

        // Synchronously append each chunk part
        for (let i = 0; i < totalChunks; i++) {
          const partPath = path.join(chunksDir, `${uploadId}_chunk_${i}`);
          if (!fs.existsSync(partPath)) {
            return res.status(400).json({ error: `Pedaço ${i} de ${totalChunks} não encontrado no servidor. Tente reenviar.` });
          }
          const partData = fs.readFileSync(partPath);
          fs.appendFileSync(finalFilePath, partData);
          try {
            fs.unlinkSync(partPath);
          } catch {
            // ignore
          }
        }

        const stats = fs.statSync(finalFilePath);
        console.log(`[Upload Chunked] Vídeo montado com sucesso: ${finalFilename} (${stats.size} bytes)`);

        return res.json({
          success: true,
          completed: true,
          url: `/uploads/${finalFilename}`,
          name: originalName,
          type: fileType,
          size: stats.size
        });
      } catch (assembleErr: any) {
        console.error("Erro ao montar chunks do vídeo:", assembleErr);
        return res.status(500).json({ error: "Falha ao finalizar montagem do arquivo: " + assembleErr.message });
      }
    };

    // Check if client is streaming raw binary (RECOMMENDED: direct octet-stream pipe)
    const isMultipart = (req.headers['content-type'] || '').includes('multipart/form-data');
    if (!isMultipart) {
      const writeStream = fs.createWriteStream(chunkPath);
      req.pipe(writeStream);
      writeStream.on('error', (err) => {
        console.error(`[Upload Chunk Stream Error] id=${uploadId} chunk=${chunkIndex}:`, err);
        return res.status(500).json({ error: "Erro ao gravar pedaço: " + err.message });
      });
      writeStream.on('finish', onChunkSaved);
      return;
    }

    // Fallback: If client sent multipart
    uploadChunk.single('chunk')(req, res, async (err) => {
      if (err) {
        console.error("[Upload Chunk Multer Error]:", err);
        return res.status(400).json({ error: err.message || "Erro no upload do pedaço do vídeo." });
      }
      await onChunkSaved();
    });
  });

  // 2. Multipart Binary File Upload (Direct Single-File Upload)
  app.post("/api/upload-file", (req, res, next) => {
    upload.single('file')(req, res, (err) => {
      if (err) {
        console.error("[Upload Multer Error]:", err);
        if (err.code === 'LIMIT_FILE_SIZE') {
          return res.status(400).json({ error: "O vídeo/arquivo excede o limite máximo permitido de 250MB." });
        }
        return res.status(400).json({ error: err.message || "Erro ao processar upload do arquivo." });
      }

      if (!req.file) {
        return res.status(400).json({ error: "Nenhum arquivo enviado no campo 'file'." });
      }

      const fileUrl = `/uploads/${req.file.filename}`;
      console.log(`[Upload] Vídeo/Arquivo salvo via Multipart: ${req.file.filename} (${req.file.size} bytes)`);

      return res.json({
        success: true,
        name: req.file.originalname,
        url: fileUrl,
        type: req.file.mimetype || 'video/mp4',
        size: req.file.size
      });
    });
  });

  // 3. File upload route (Base64 JSON Fallback)
  app.post("/api/upload", (req, res) => {
    try {
      const { name, type, data } = req.body;
      if (!name || !data) {
        return res.status(400).json({ error: "Nome e dados do arquivo são obrigatórios." });
      }

      // Extract base64 content
      let base64Data = data;
      let mimeType = type || 'application/octet-stream';
      if (typeof data === 'string' && data.includes(',')) {
        const parts = data.split(',');
        const mimeMatch = parts[0].match(/:(.*?);/);
        if (mimeMatch) {
          mimeType = mimeMatch[1];
        }
        base64Data = parts[1];
      }

      const buffer = Buffer.from(base64Data, 'base64');
      if (buffer.length > 250 * 1024 * 1024) {
        return res.status(400).json({ error: "Arquivo excede o limite máximo permitido de 250MB." });
      }

      const ext = path.extname(name) || '';
      const baseRaw = path.basename(name, ext).replace(/[^a-zA-Z0-9_-]/g, '_').substring(0, 40) || 'arquivo';
      const safeFilename = `${Date.now()}_${Math.random().toString(36).substring(2, 8)}_${baseRaw}${ext}`;
      
      const filePath = path.join(uploadsDir, safeFilename);
      fs.writeFileSync(filePath, buffer);

      const fileUrl = `/uploads/${safeFilename}`;
      console.log(`[Upload] Arquivo gravado com sucesso: ${safeFilename} (${buffer.length} bytes)`);

      res.json({
        success: true,
        name: name,
        url: fileUrl,
        type: mimeType,
        size: buffer.length
      });
    } catch (uploadErr: any) {
      console.error("Erro no upload de arquivo:", uploadErr);
      res.status(500).json({ error: uploadErr?.message || "Falha ao processar arquivo no servidor." });
    }
  });

  // API routes FIRST
  app.post("/api/send-notification", async (req, res) => {
    const { tokens, title, body, isUrgent, url, data } = req.body;

    if (!tokens || !Array.isArray(tokens) || !tokens.length) {
      return res.status(400).json({ error: "No tokens provided" });
    }

    const uniqueTokens = Array.from(new Set(tokens.filter((t: any) => typeof t === 'string' && t.trim().length > 10)));
    if (!uniqueTokens.length) {
      return res.status(400).json({ error: "Nenhum token válido fornecido" });
    }

    try {
      const isUrgentBool = isUrgent === true || isUrgent === 'true';
      const response = await admin.messaging().sendEachForMulticast({
        tokens: uniqueTokens,
        notification: {
          title,
          body,
        },
        data: {
          title: String(title || ''),
          body: String(body || ''),
          isUrgent: isUrgentBool ? 'true' : 'false',
          url: url || '/ilhas-de-edicao',
          ...(data || {})
        },
        webpush: {
          headers: {
            Urgency: isUrgentBool ? 'high' : 'normal',
          },
          notification: {
            title,
            body,
            icon: RIC_LOGO_URL,
            badge: RIC_LOGO_URL,
            vibrate: isUrgentBool ? [400, 150, 400, 150, 700] : [200, 100, 200],
            requireInteraction: isUrgentBool,
            tag: isUrgentBool ? `urgent-pauta-${Date.now()}` : undefined,
            renotify: true,
          },
          fcmOptions: {
            link: url || '/ilhas-de-edicao',
          },
        },
      });
      res.json({ success: true, response });
    } catch (error: any) {
      console.error("Error sending notification:", error);
      res.status(500).json({ error: error?.message || "Failed to send notification" });
    }
  });

  // Specialized route to broadcast urgent pauta alerts to editors
  app.post("/api/notify-urgent-pauta", async (req, res) => {
    const { title, editorId, editorName, pautaId, url } = req.body;

    try {
      let targetTokens: string[] = [];

      if (adminDb) {
        if (editorId) {
          // Specific editor assigned
          const userDoc = await adminDb.collection("users").doc(editorId).get();
          if (userDoc.exists && Array.isArray(userDoc.data()?.fcmTokens)) {
            targetTokens.push(...userDoc.data().fcmTokens);
          } else {
            // Find user where uid or name matches
            const snap = await adminDb.collection("users").get();
            snap.forEach((d: any) => {
              const u = d.data();
              const idMatches = d.id.toLowerCase() === editorId.toLowerCase() || (u.uid && u.uid.toLowerCase() === editorId.toLowerCase());
              const nameMatches = u.name && editorName && u.name.toLowerCase().includes(editorName.toLowerCase());
              if ((idMatches || nameMatches) && Array.isArray(u.fcmTokens)) {
                targetTokens.push(...u.fcmTokens);
              }
            });
          }
        } else {
          // Unassigned urgent pauta -> notify all editors
          const snap = await adminDb.collection("users").get();
          snap.forEach((d: any) => {
            const u = d.data();
            const isEditor = u.role === 'editor' || 
              (u.name && ['jamir','jean','zand','valdeilton','marcos','paulo','lucas'].some((n: string) => u.name.toLowerCase().includes(n)));
            if (isEditor && Array.isArray(u.fcmTokens)) {
              targetTokens.push(...u.fcmTokens);
            }
          });
        }
      }

      const uniqueTokens = Array.from(new Set(targetTokens.filter((t: any) => typeof t === 'string' && t.trim().length > 10)));
      if (uniqueTokens.length === 0) {
        return res.json({ success: true, count: 0, message: "Nenhum editor com token Web Push ativo no momento." });
      }

      const notifTitle = editorId
        ? `🚨 PAUTA URGENTE ATRIBUÍDA: ${title}`
        : `🚨 RETRANCA URGENTE NA FILA ABERTA!`;

      const notifBody = editorId
        ? `${editorName || 'Editor'}, a matéria "${title}" requer edição imediata na sua ilha!`
        : `A matéria urgente "${title}" está aguardando editor livre na Central RIC.`;

      const response = await admin.messaging().sendEachForMulticast({
        tokens: uniqueTokens,
        notification: {
          title: notifTitle,
          body: notifBody,
        },
        data: {
          title: notifTitle,
          body: notifBody,
          isUrgent: 'true',
          pautaId: String(pautaId || ''),
          url: url || '/ilhas-de-edicao',
        },
        webpush: {
          headers: {
            Urgency: 'high',
          },
          notification: {
            title: notifTitle,
            body: notifBody,
            icon: RIC_LOGO_URL,
            badge: RIC_LOGO_URL,
            vibrate: [400, 150, 400, 150, 700],
            requireInteraction: true,
            tag: pautaId ? `urgent-pauta-${pautaId}` : `urgent-${Date.now()}`,
            renotify: true,
          },
          fcmOptions: {
            link: url || '/ilhas-de-edicao',
          },
        },
      });

      return res.json({ success: true, count: uniqueTokens.length, response });
    } catch (err: any) {
      console.error("Error in /api/notify-urgent-pauta:", err);
      return res.status(500).json({ error: err.message });
    }
  });

  // Catch unmatched API routes and reply with JSON
  app.all("/api/*", (req, res) => {
    res.status(404).json({ error: `Rota de API não encontrada: ${req.method} ${req.originalUrl}` });
  });

  // Global API error handler
  app.use("/api/*", (err: any, req: any, res: any, next: any) => {
    console.error("Erro interno detectado em rota de API:", err);
    res.status(err.status || 500).json({ 
      error: err.message || "Erro interno do servidor.",
      code: err.code || "INTERNAL_ERROR"
    });
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { 
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true'
      },
      appType: "spa",
    });
    app.use(vite.middlewares);

    // Fallback for SPA routing in development
    app.get('*', async (req, res, next) => {
      try {
        const url = req.originalUrl;
        if (url.startsWith('/api/')) return next();
        let template = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf-8');
        template = await vite.transformIndexHtml(url, template);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(template);
      } catch (e: any) {
        vite.ssrFixStacktrace(e);
        next(e);
      }
    });
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });

  server.on('error', (err: any) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Port ${PORT} is already in use.`);
    } else {
      console.error('Server listen error:', err);
    }
  });
}

startServer();
