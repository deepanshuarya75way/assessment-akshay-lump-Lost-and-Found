const express = require('express');
const multer = require('multer');
const cors = require('cors');
const path = require('path');
const mongoose = require('mongoose');

// connect to local MongoDB
mongoose.connect('mongodb://127.0.0.1:27017/campus-lost-found')
    .then(() => console.log('Connected to MongoDB!'))
    .catch(err => console.error('MongoDB connection error:', err));

// create a blueprint for our database items
const itemSchema = new mongoose.Schema({
    imageName: String, // matches the file in the uploads folder
    finderName: String,
    phone: String,
    location: String
});
const FoundItem = mongoose.model('FoundItem', itemSchema);

const app = express();
const port = 3000;
const { spawn } = require('child_process');
// middleware
app.use(cors());
app.use(express.static('public')); // this tells Node to serve your HTML CSS from the public folder
// standard middleware
app.use(cors());
app.use(express.static('public'));

// this unlocks the folder so the website can see the pictures!
app.use('/uploads', express.static('uploads'));


// configure Multer to save uploaded images to the uploads folder
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, 'uploads/');
    },
    filename: (req, file, cb) => {
        // gives every image a unique name based on the current time
        cb(null, Date.now() + path.extname(file.originalname)); 
    }
});
const upload = multer({ storage: storage });
// API Route 1-Handle Found item uploads
app.post('/upload-found', upload.single('found-image'), async (req, res) => {
    if (!req.file) return res.status(400).send('No image uploaded.');
    const imagePath = req.file.path;
    const filename = req.file.filename;

    try {
        //  save contact info to mongodb
        const newItem = new FoundItem({
            imageName: filename,
            finderName: req.body.finderName, 
            phone: req.body.phone,
            location: req.body.location
        });
        await newItem.save();
        console.log(`Saved item to Database: ${filename}`);

        // tell Python to SAVE the math fingerprint
        const pythonProcess = spawn('python', ['matcher.py', 'save', imagePath]);

        pythonProcess.on('close', () => {
            res.json({ message: 'Found item saved to DB and ML dataset!' });
        });
    } catch (err) {
        console.error(err);
        res.status(500).send('Database error');
    }
});
// API Route 2-Handle Lost item uploads->search
app.post('/upload-lost', upload.single('lost-image'), (req, res) => {
    if (!req.file) return res.status(400).send('No image uploaded.');
    const imagePath = req.file.path; 

    const pythonProcess = spawn('python', ['matcher.py', 'search', imagePath]);
    let matchedImages = [];

    pythonProcess.stdout.on('data', (data) => {
        const text = data.toString().trim();
        if (text.includes("MATCHES:")) {
            const fileString = text.replace("MATCHES:", "");
            if (fileString.length > 0) {
                matchedImages = fileString.split(',');
            }
        }
    });

    // when Python finishes, look up the names and phone numbers in MongoDB
    pythonProcess.on('close', async () => {
        console.log(`Python found these images:`, matchedImages);
        try {
            // find these exact images in the database to get the contact info
            const dbResults = await FoundItem.find({ imageName: { $in: matchedImages } });
            
            // send the full database objects back to the website
            res.json({ matches: dbResults }); 
        } catch (err) {
            console.error("Database lookup error:", err);
            res.status(500).send("Database error");
        }
    });
});
app.listen(port, () => {
    console.log(`Server is running! Open http://localhost:${port} in your browser.`);
});