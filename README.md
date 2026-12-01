# 💊 Dada-Dadi Dawai Saathi

### AI-Powered Multilingual Medicine Companion for Senior Citizens

Helping elderly people manage their medicines through voice-first interaction, multilingual support, smart reminders, and family connectivity.

<p align="center">
  <img src="https://img.shields.io/badge/AI-Powered-blueviolet?style=for-the-badge" />
  <img src="https://img.shields.io/badge/Voice-First-orange?style=for-the-badge" />
  <img src="https://img.shields.io/badge/11-Languages-success?style=for-the-badge" />
  <img src="https://img.shields.io/badge/Hackathon-Scaler%20×%20Wispr%20Flow-blue?style=for-the-badge" />
</p>

---

## 🌟 About the Project

**Dada-Dadi Dawai Saathi** is an AI-powered medicine companion designed to make medication management easier for senior citizens.

The application provides a simple, voice-oriented experience that helps users interact with medication reminders, communicate their medication status, and stay connected with family members.

It focuses on accessibility, simplicity, multilingual interaction, and safety-first assistance.

## ✨ Key Features

- 💊 **Smart Medicine Reminders** – Helps users keep track of scheduled medicines.
- 🎙️ **Voice-Based Interaction** – Allows seniors to respond to medication reminders using voice.
- 🌍 **Multilingual Support** – Offers 11 Indian language options.
- 🧠 **AI-Powered Response Interpretation** – Identifies responses such as confirmation, missed doses, unclear responses, and medical questions.
- 👨‍👩‍👧 **Family Dashboard** – Provides family members with medication-related status information.
- ⚡ **Live Updates** – Uses Server-Sent Events (SSE) for real-time updates.
- 🛡️ **Safety-First Design** – Avoids presenting the application as a replacement for professional medical advice.

## 🌐 Supported Languages

| Language | Native Name | Code |
|---|---|---|
| Hindi | हिन्दी | `hi-IN` |
| Odia | ଓଡ଼ିଆ | `or-IN` |
| Gujarati | ગુજરાતી | `gu-IN` |
| Marathi | मराठी | `mr-IN` |
| Tamil | தமிழ் | `ta-IN` |
| Telugu | తెలుగు | `te-IN` |
| Bengali | বাংলা | `bn-IN` |
| Kannada | ಕನ್ನಡ | `kn-IN` |
| Malayalam | മലയാളം | `ml-IN` |
| Punjabi | ਪੰਜਾਬੀ | `pa-IN` |
| English | English | `en-IN` |

*Language options are available in the application. Native-language quality should be reviewed and validated before relying on translations for important medication information.*

## 🏗️ Project Architecture

```mermaid
flowchart TD
    A[Senior Citizen] --> B[React Frontend]
    C[Family Member] --> B

    B --> D[Express Backend]
    D --> E[AI Response Interpretation]
    D --> F[Medication Scheduler]
    D --> G[SQLite Database]

    F --> D
    D --> H[SSE Live Updates]
    H --> B
```

## 🛠️ Tech Stack

### Frontend
- React
- Vite
- JavaScript
- Lucide React
- Tesseract.js

### Backend
- Node.js
- Express.js
- SQLite
- better-sqlite3
- Server-Sent Events (SSE)

### Development & Deployment
- Docker
- Docker Compose
- Git & GitHub

## 📁 Project Structure

```text
Dada-Dadi-Dawai-Saathi/
│
├── Backend/
│   ├── src/
│   ├── package.json
│   └── ...
│
├── frontend/
│   ├── src/
│   ├── package.json
│   └── ...
│
├── Model_generation&Refinemnt/
│
├── docker-compose.yml
├── .gitignore
└── README.md
```

## 🚀 Getting Started

### Prerequisites

Make sure you have installed:

- Node.js 20 or later
- npm
- Docker Desktop (recommended)

### Run Using Docker

**1. Clone the repository**

```bash
git clone https://github.com/sujitnayak-web/Dada-Dadi-Dawai-Saathi-A-Scaler-Wispr-Flow-hackathon.git
```

**2. Open the project directory**

```bash
cd Dada-Dadi-Dawai-Saathi-A-Scaler-Wispr-Flow-hackathon
```

**3. Build and start the application**

```bash
docker compose up --build
```

**4. Open the application**

| Service | URL |
|---|---|
| Frontend | http://localhost:5173 |
| Backend | http://localhost:3000 |

### Stop the Application

```bash
docker compose down
```

## 🔐 Safety & Responsibility

Dada-Dadi Dawai Saathi is intended to assist with medication reminders and medication-related communication.

- It does not replace doctors, pharmacists, or professional medical advice.
- Users should follow prescriptions provided by qualified healthcare professionals.
- AI-generated interpretations should not be treated as medical diagnoses.
- Medication-related uncertainty should be referred to a qualified healthcare professional.

## 🎯 Our Vision

We envision a future where senior citizens can manage everyday medication routines more independently while staying connected with their families.

Our goal is to make technology more accessible, understandable, and supportive for elderly people.

## 👨‍💻 Team Odyssey

**Built for the Scaler × Wispr Flow Hackathon**

A project focused on combining AI, voice-first interaction, and accessibility to solve a real-world problem.

---

<p align="center">
  Made with ❤️ by <b>Team Odyssey</b>
</p>
