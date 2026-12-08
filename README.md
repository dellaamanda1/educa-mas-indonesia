# EDUCA-MAS Indonesia

Prototipe tugas besar untuk memetakan profil kebutuhan pendidikan SD di 38 provinsi. Sistem menghitung siswa per rombel, persentase kelas rusak sedang atau berat, dan persentase kepala sekolah dan guru di bawah S1 dari CSV 2023/2024. [Dataset](https://www.kaggle.com/datasets/puanbeningpastika/dataset-pendidikan-sd-indonesia-2023-2024)

`kelayakan-pendidikan-indonesia.csv` adalah salinan tanpa perubahan dari *Dataset Pendidikan SD Indonesia Tahun 2023–2024* yang dipublikasikan oleh `puanbeningpastika`. Metadata Kaggle mencantumkan ODbL untuk basis data dan DbCL untuk isinya. [Dataset Kaggle](https://www.kaggle.com/datasets/puanbeningpastika/dataset-pendidikan-sd-indonesia-2023-2024) · [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) · [DbCL 1.0](https://opendatacommons.org/licenses/dbcl/1-0/)

## Jalankan website di Windows

Gunakan **Python 3.13**, Git, dan PowerShell. Ikuti empat langkah berikut untuk menjalankan analisis pertama dengan **Demo lokal**. Dataset dan aset peta sudah ada di repositori.

### 1. Salin repositori dan buka folder proyek

Di PowerShell, masuk ke folder tempat Anda ingin menyimpan proyek. Jika proyek sudah ada, langsung buka folder yang berisi `main.py` dan lanjut ke langkah 2.

```powershell
git clone "https://github.com/AbelChrisnaldi/educa-mas-indonesia.git"
Set-Location educa-mas-indonesia
```

### 2. Buat lingkungan virtual dan pasang dependensi web

```powershell
python --version
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-web.txt
.\.venv\Scripts\python.exe -m pip check
```

Pastikan `python --version` menampilkan `3.13.x`. Jika `.venv` sudah ada dan memakai Python 3.13, lewati pembuatan ulang. Lanjutkan setelah `pip check` menampilkan `No broken requirements found.`

### 3. Nyalakan server

```powershell
$env:LANGSMITH_TRACING = 'false'
.\.venv\Scripts\python.exe -m uvicorn app.web:app --host 127.0.0.1 --port 8000
```

Pengaturan tracing di atas hanya berlaku di terminal ini. Tunggu sampai terminal menampilkan `Uvicorn running on http://127.0.0.1:8000`, lalu buka [Dashboard lokal](http://127.0.0.1:8000). Alamat `127.0.0.1` membatasi akses ke komputer ini. Biarkan terminal terbuka selama website digunakan. Tekan **Ctrl+C** untuk menghentikan server.

### 4. Jalankan analisis nasional pertama

1. Pastikan header menunjukkan **Backend aktif**, lalu pilih **Multi-Agent System** di sidebar.
2. Pilih **Nasional** pada **Jenis analisis** dan **Demo lokal** pada **Mode**. Pastikan permintaannya `Analisis seluruh provinsi`, lalu klik **Jalankan Analisis**.
3. Setelah status menjadi **Selesai**, klik **Buka Laporan**. Kembali ke **Dashboard** untuk melihat peta dan ringkasan **38 provinsi**. Hasil bisa dibuka kembali di **Laporan & Dokumentasi**.

Dengan mode **Demo lokal** dan pengaturan tracing pada langkah 3, analisis berjalan tanpa API key dan tanpa mengirim trace ke LangSmith. Pada instalasi baru, panel hasil masih kosong sampai analisis nasional pertama selesai.

## Opsional — Jalankan agent dengan Groq

1. Buka PowerShell di folder proyek, lalu buat atau buka file konfigurasi lokal.

   ```powershell
   if (-not (Test-Path -LiteralPath .env)) { Copy-Item -LiteralPath .env.example -Destination .env }
   notepad .env
   ```

2. Isi `GROQ_API_KEY` setelah tanda `=` di `.env`. Simpan, tekan **Ctrl+C** di terminal Uvicorn, lalu ulangi langkah 3.
3. Buka **Multi-Agent System**, pilih mode **Groq**, lalu klik **Muat daftar** jika ingin memilih model. `GROQ_MODEL` di `.env` menjadi model default saat Anda belum memilih.
4. Klik **Jalankan Analisis**. Mode ini mengirim permintaan agent ke Groq. Pilih node di diagram untuk melihat model, tool, dan ringkasan input serta output agent.

Jika Groq mengembalikan `tool_use_failed`, agent mencoba sekali lagi dengan `GROQ_FALLBACK_MODEL`. Model cadangannya secara default `openai/gpt-oss-20b` dan memakai kunci Groq yang sama. Isi `GROQ_FALLBACK_MODEL=` untuk mengulang dengan model utama. Trace menyimpan model yang dipakai dan tahap yang ditolak.

## Uji instalasi dari PowerShell

```powershell
$env:LANGSMITH_TRACING = 'false'
$env:EDUCA_TEST_GROQ = '0'
.\.venv\Scripts\python.exe main.py analyze --mode demo --query "Profil Jawa Timur"
.\.venv\Scripts\python.exe -m pytest -q --junitxml artifacts/web-test-results.xml
```

Uji pertama seharusnya menampilkan `Status **completed**` dan lokasi laporan di `outputs/`. Pytest menjalankan tes lokal dengan simulasi respons Groq. Tes API langsung dilewati selama `EDUCA_TEST_GROQ=0`. Muat ulang Dashboard untuk melihat ringkasan pengujian terbaru di **Evaluasi Model**.

Untuk menyiapkan hasil nasional dari CLI, gunakan `.\.venv\Scripts\python.exe main.py prepare`. Setelah `GROQ_API_KEY` terisi, Anda dapat menguji kelima agent langsung ke Groq dengan perintah berikut.

```powershell
.\.venv\Scripts\python.exe main.py verify
```

Gunakan `.\.venv\Scripts\python.exe main.py --help` untuk melihat perintah CLI lain.

## Opsional — Lihat graph di LangGraph Studio

Buka PowerShell terpisah di folder proyek. Server Studio menggunakan port **2024**, sedangkan website menggunakan port **8000**.

```powershell
if (-not (Test-Path -LiteralPath .env)) { Copy-Item -LiteralPath .env.example -Destination .env }
.\.venv\Scripts\python.exe -m pip install -c requirements.txt "langgraph-cli[inmem]"
$env:LANGSMITH_TRACING = 'false'
.\.venv\Scripts\langgraph.exe dev --no-reload
```

Buka URL Studio yang muncul di terminal dan pilih graph `educa_mas`. Di panel **Input**, pilih format **JSON**, masukkan contoh berikut, lalu klik **Submit**. Buka `laporan → output` untuk melihat hasilnya. [Panduan Studio](https://docs.langchain.com/langsmith/quick-start-studio)

```json
{
  "query": "Profil Jawa Timur",
  "mode": "demo"
}
```

## Opsional — Kirim trace ke LangSmith

1. Di LangSmith, pilih **Connect an agent** dan buat entri dengan ID `educa-mas-indonesia`.
2. Isi `LANGSMITH_API_KEY` dengan kunci dari workspace tersebut. Atur tiga variabel di `.env` seperti di bawah dan hapus variabel lama `LANGSMITH_PROJECT` jika ada.

   ```dotenv
   LANGSMITH_TRACING=true
   LANGSMITH_AGENT_ID=educa-mas-indonesia
   LANGSMITH_AGENT_ENVIRONMENT=local
   ```

3. Hentikan server yang akan Anda gunakan. Di terminal itu, hapus pengaturan tracing sementara dengan `Remove-Item Env:LANGSMITH_TRACING -ErrorAction SilentlyContinue`. Jalankan kembali perintah Uvicorn atau LangGraph **tanpa** baris yang mengatur tracing ke `false`.
4. Jalankan analisis baru. Di LangSmith, buka **Tracing** pada agent yang didaftarkan dan pilih environment **Local**. Trace dari website bernama **EDUCA-MAS Website**.

Langkah ini mengirim detail eksekusi baru ke LangSmith. Riwayat yang sebelumnya tersimpan lokal tetap bisa dibuka dari **Laporan & Dokumentasi**. [Pendaftaran agent](https://docs.langchain.com/langsmith/create-an-agent) · [Pengiriman trace](https://docs.langchain.com/langsmith/log-traces-to-agent)

## Chatbot Asisten AI (gratis)

Website memiliki chatbot untuk membantu pengguna yang bingung memakai website. Chatbot memakai **Groq** (tier gratis) dengan kunci `GROQ_API_KEY` yang sama seperti mode Groq.

1. Isi `GROQ_API_KEY` di `.env`. Kunci gratis bisa dibuat di [console.groq.com](https://console.groq.com/keys).
2. Mulai ulang server Uvicorn.
3. Klik tombol biru **Butuh bantuan?** di pojok kanan bawah halaman mana pun, atau buka menu **Asisten AI** untuk tampilan layar penuh.

Chatbot mengetahui halaman yang sedang dibuka, sehingga pertanyaan seperti "jelaskan halaman ini" dijawab sesuai halaman tersebut. Riwayat chat disimpan di tab browser sampai tab ditutup atau tombol **Percakapan baru** diklik. Jika batas pemakaian gratis Groq tercapai, chatbot menampilkan pesan untuk mencoba lagi sebentar.

## Menggunakan dashboard

- Pemilihan model Groq juga tersedia di halaman **Analisis Provinsi**. Pilihan berlaku untuk satu eksekusi. Daftar model analisis menyertakan model percakapan yang tersedia bagi akun Groq.
- Riwayat CLI dan website memakai folder `outputs/` yang sama. Eksekusi web mencatat waktu node di `web_events.json`. Eksekusi CLI sebelumnya memiliki trace tanpa waktu per node. Studio lokal dapat dibuka setelah `langgraph dev` berjalan pada port 2024.
- Halaman Laporan menampilkan berkas dari eksekusi yang dipilih. Isi `web/team.json` dengan objek anggota seperti `{"name":"Nama Mahasiswa","nim":"NIM"}` setelah daftar anggota dikonfirmasi.
- Peta memakai batas 38 provinsi yang kompatibel dengan daftar wilayah dataset. Geometri disimpan bersama aset frontend agar visualisasi dapat dirender tanpa peta dasar eksternal. [Sumber GeoJSON](https://github.com/denyherianto/indonesia-geojson-topojson-maps-with-38-provinces) · [Lisensi CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

## Cara kerja

- Graph nasional dan profil menjalankan Supervisor, Pengolahan Data, Klasterisasi, Analisis, Rekomendasi, dan validator bukti. Statistik hanya memakai Supervisor dan Pengolahan Data.
- Mode Groq membuat lima agent LangChain dengan tool lokal dan respons Pydantic. Supervisor hingga Analisis memvalidasi keputusan terhadap keluaran Python. Agent Rekomendasi memilih ID bukti. Python merender angka, label, tindakan, dan narasi dari bukti yang lolos validasi.
- Mode demo/offline menggunakan tool lokal dan keputusan deterministik. Kegagalan Groq menghasilkan `tool_error` atau `review_required` sesuai penyebab. Pengguna memilih mode eksekusi secara eksplisit.
- StandardScaler dan K-Means memakai seluruh 38 provinsi dengan `k=3`, `random_state=42` dan `n_init=20`. Skor silhouette, ukuran kelompok dan ARI dari lima seed dilaporkan. Jika baseline gagal, graph mengevaluasi k=4, 5, dan 2 sebelum masuk ke **Analisis Terhenti** dan menampilkan penyebabnya. Jika baseline lolos, ketiga kandidat pembanding tetap dievaluasi untuk sensitivitas.
- Rerata tiga centroid terstandar berbobot sama mengurutkan label Layak, Cukup, dan Prioritas secara relatif. Nilai ini berlaku untuk snapshot dan aturan prototipe. PCA menampilkan proyeksi dua dimensi untuk visualisasi.
- Query menerima nama resmi provinsi dan alias di `app/data.py`, termasuk Jatim, Jateng, Jabar, DKI Jakarta, DIY, NTB, NTT, Kepri dan Babel. Mode ini menerima statistik atau profil satu provinsi, serta analisis nasional. Nama dan permintaan yang di luar cakupan masuk jalur koreksi.

## Artefak

Setiap eksekusi menyimpan `summary.md`, `run_report.json`, `trace.json`, `graph.mmd`, dan `graph.png` di folder unik di `outputs/`. Jalur data menambahkan audit CSV. Jalur klasterisasi menambahkan evaluasi. Analisis yang mencapai pelabelan menyertakan tabel provinsi dan centroid serta grafik PCA.

Cache hasil ada di `artifacts/` dan ditautkan ke checksum data, konfigurasi, dan versi scikit-learn. Model/scaler diekspor sebagai joblib. Query membaca hasil numerik dari JSON. Gunakan `--dataset`, `--artifacts`, dan `--outputs` **sebelum** subperintah untuk mengubah lokasi.

## Pemeriksaan sebelum push ke GitHub

Simpan kredensial di `.env`. Repositori menyertakan `.env.example` dengan kolom kunci kosong. [.gitignore](.gitignore) mengecualikan `.env`, cache, hasil eksekusi, dan arsip lokal.

```powershell
git check-ignore -- .env outputs/ artifacts/ .venv/ .langgraph_api/
git ls-files -- .env
git status --short
git diff --cached --name-only
```

`git ls-files -- .env` seharusnya kosong. Periksa daftar file yang disiapkan sebelum commit. Jika perubahan sudah di-commit dan belum di-push, lihat daftar filenya dengan `git diff --name-only origin/main..HEAD`. Jika sebuah kunci pernah dibagikan atau masuk commit, cabut kunci lama dan buat kunci baru. [Panduan GitHub untuk file yang diabaikan](https://docs.github.com/en/get-started/git-basics/ignoring-files)

## Jika ada kendala

| Gejala | Cara memeriksa |
| --- | --- |
| Python atau dependensi gagal dijalankan | Cek folder yang berisi `main.py`, pastikan Python 3.13, lalu ulangi langkah 2. |
| Port 8000 sudah dipakai | Jika dashboard sudah berjalan, buka alamat yang sama. Jika sedang dipakai layanan lain, jalankan Uvicorn dengan `--port 8001` dan buka `http://127.0.0.1:8001`. |
| Mode Groq belum tersedia | Pastikan `GROQ_API_KEY` terisi di `.env` dan mulai ulang Uvicorn. Mode **Demo lokal** masih bisa digunakan. |
| Studio menampilkan `Failed to fetch` | Cek terminal `langgraph dev`. Setelah API di `127.0.0.1:2024` siap, muat ulang Studio. |
| Analisis menampilkan **Analisis Terhenti** | Buka **Lihat penyebabnya** di monitor atau detail laporan untuk membaca pesan dari workflow. |
