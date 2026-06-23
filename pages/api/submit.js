import nextConnect from "next-connect";
import multer from "multer";
import { google } from "googleapis";
import fs from "fs";
import path from "path";

const upload = multer({
  dest: "/tmp",
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowedTypes = ['image/jpeg', 'image/png', 'application/pdf'];
    if (!allowedTypes.includes(file.mimetype)) {
      cb(new Error('Invalid file type. Only JPEG, PNG and PDF files are allowed.'));
      return;
    }
    cb(null, true);
  }
});

const apiRoute = nextConnect({
  onError(error, req, res) {
    console.error("API Error:", error);
    res.status(501).json({ error: `Sorry, something went wrong! ${error.message}` });
  },
  onNoMatch(req, res) {
    res.status(405).json({ error: `Method '${req.method}' Not Allowed` });
  },
});

apiRoute.use(upload.single("file"));

apiRoute.post(async (req, res) => {
  try {
    const privateKey = Buffer.from(process.env.GOOGLE_PRIVATE_KEY_B64, "base64").toString("utf8");

    const auth = new google.auth.JWT(
      process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
      null,
      privateKey,
      ["https://www.googleapis.com/auth/drive", "https://www.googleapis.com/auth/spreadsheets"]
    );
    const drive = google.drive({ version: "v3", auth });
    const sheets = google.sheets({ version: "v4", auth });

    const fileMeta = {
      name: req.file.originalname,
      parents: [process.env.GOOGLE_DRIVE_FOLDER_ID],
    };
    const media = {
      mimeType: req.file.mimetype,
      body: fs.createReadStream(req.file.path),
    };

    const driveRes = await drive.files.create({
      resource: fileMeta,
      media: media,
      fields: "id, webViewLink",
      supportsAllDrives: true,
    });

    await drive.permissions.create({
      fileId: driveRes.data.id,
      requestBody: { role: "reader", type: "anyone" },
      supportsAllDrives: true,
    });

    const fileLink = driveRes.data.webViewLink;

    const row = [
      req.body.studentName,
      req.body.email,
      req.body.phone,
      req.body.altPhone,
      req.body.registered,
      req.body.referral || "",
      req.body.country,
      req.body.university,
      fileLink,
      req.body.recommend,
      new Date().toISOString(),
      req.body.feedback || "",
    ];

    await sheets.spreadsheets.values.append({
      spreadsheetId: process.env.GOOGLE_SHEETS_ID,
      range: "Sheet1!A1",
      valueInputOption: "USER_ENTERED",
      requestBody: { values: [row] },
    });

    fs.unlinkSync(req.file.path);
    res.status(200).json({ ok: true });
  } catch (error) {
    console.error("API Error:", error);
    if (req.file?.path) {
      try { fs.unlinkSync(req.file.path); } catch (e) {}
    }
    res.status(500).json({ error: error.message });
  }
});

export const config = { api: { bodyParser: false } };
export default apiRoute;
