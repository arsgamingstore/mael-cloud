<p align="center">
    <img src="doc/demo/logo.png" width="80px" />
    <h1 align="center">Cloud Mail</h1>
    <p align="center"><strong>Platform layanan email all-in-one berbasis Cloudflare. satu platform buat nge-manage semua kebutuhan email dengan teknologi Cloudflare.</strong></p>
    <p align="center">
        <a href="https://www.cloudflare.com/" target="_blank">
            <img src="https://img.shields.io/badge/Cloudflare-F38020?labelColor=F38020&amp;color=F38020&amp;logo=cloudflare&amp;logoColor=white" alt="Cloudflare" />
        </a>
        <a href="https://github.com/maillab/cloud-mail/releases" target="_blank" >
            <img src="https://img.shields.io/github/v/release/maillab/cloud-mail?logo=github&amp;logoColor=white" alt="releases" />
        </a>
        <a href="https://github.com/maillab/cloud-mail/tree/main?tab=MIT-1-ov-file" target="_blank" >
            <img src="https://img.shields.io/badge/license-MIT-green" />
        </a>
    </p>
    <p align="center">
        <a href="https://skymail.ink">Demo Online</a> · <a href="https://docs.skymail.ink">Dokumentasi Deploy</a>
    </p>
    <p align="center">
        <a href="https://trendshift.io/repositories/20459" target="_blank" >
            <img src="https://trendshift.io/api/badge/repositories/20459" alt="trendshift" >
        </a>
        <a href="https://hellogithub.com/repository/1b1da1f9ae4c4175baa3d762b4e0ba41" target="_blank">
            <img src="https://api.hellogithub.com/v1/widgets/recommend.svg?rid=1b1da1f9ae4c4175baa3d762b4e0ba41" alt="HelloGitHub" />
        </a>
    </p>
</p>

## Sekilas tentang Project

Cukup pakai satu domain aja, lu udah bisa bikin banyak alamat email yang berbeda, mirip kayak layanan email pada umumnya.

Project ini juga support deployment ke Cloudflare Workers, jadi bisa lebih hemat biaya server sekaligus memungkinkan lu buat punya dan ngejalanin layanan email sendiri.

## Demo Project

| ![](/doc/demo/en/demo.jpg)  | ![](/doc/demo/en/demo1.jpg) |
|-----------------------------|-----------------------------|
| ![](/doc/demo/en/demo2.jpg) | ![](/doc/demo/en/demo3.jpg) |

## Fitur-Fitur yang Tersedia

- **💰 Hemat Biaya:** Bisa di-deploy ke Cloudflare Workers, jadi nggak perlu keluar biaya server yang besar.
- **💻 Responsive Design:** Tampilan otomatis menyesuaikan ukuran layar PC maupun sebagian besar browser mobile.
- **📧 Pengiriman Email:** Terintegrasi dengan Cloudflare Email dan Resend untuk mengirim email, termasuk fitur bulk email (kirim email massal).
- **🛡️ Fitur Admin:** Admin bisa manage user dan email, lengkap dengan kontrol akses berbasis RBAC untuk mengatur permission serta batas penggunaan resource.
- **📦 Kirim & Terima Attachment:** Support pengiriman dan penerimaan file lampiran, dengan Cloudflare R2 sebagai object storage untuk menyimpan dan men-download file.
- **🔔 Notifikasi Email:** Email yang masuk bisa otomatis di-forward ke bot Telegram atau layanan email provider lainnya.
- **📡 Open API:** Support API untuk generate banyak akun user sekaligus dan melakukan pencarian email berdasarkan berbagai parameter.
- **🔢 Deteksi OTP Otomatis:** Menggunakan Workers AI untuk mengenali kode verifikasi (OTP) secara otomatis dari email yang masuk.
- **📈 Visualisasi Data:** Menggunakan ECharts untuk menampilkan statistik sistem, termasuk pertumbuhan user dan jumlah email dalam bentuk visual.
- **🎨 Customisasi Tampilan:** Bisa custom judul website, background halaman login, hingga tingkat transparansi tampilan.
- **🤖 Human Verification:** Terintegrasi dengan Cloudflare Turnstile untuk mencegah bot melakukan registrasi akun secara massal.
- **📜 Dan Fitur Lainnya:** Masih terus dalam tahap development, jadi bakal ada fitur-fitur baru ke depannya.

## Tech Stack (Teknologi yang Digunakan)

- **Platform:** [Cloudflare Workers](https://developers.cloudflare.com/workers/)
- **Web Framework:** [Hono](https://hono.dev/)
- **ORM:** [Drizzle](https://orm.drizzle.team/)
- **Frontend Framework:** [Vue 3](https://vuejs.org/)
- **UI Framework:** [Element Plus](https://element-plus.org/)
- **Email Service:** [Cloudflare Email](https://developers.cloudflare.com/email-service/) / [Resend](https://resend.com/)
- **Caching:** [Cloudflare KV](https://developers.cloudflare.com/kv/)
- **Database:** [Cloudflare D1](https://developers.cloudflare.com/d1/)
- **File Storage:** [Cloudflare R2](https://developers.cloudflare.com/r2/)

## Struktur Direktori (Folder Project)

```
mael-cloud
├── mail-worker                    # Backend Worker
│   ├── src
│   │   ├── api                    # Layer API endpoint
│   │   ├── const                  # Konstanta project
│   │   ├── dao                    # Layer akses data
│   │   ├── email                  # Proses penerimaan dan pengelolaan email
│   │   ├── entity                 # Entity database
│   │   ├── error                  # Custom error / exception
│   │   ├── hono                   # Konfigurasi framework, interceptor, dan global error
│   │   ├── i18n                   # Internasionalisasi bahasa
│   │   ├── init                   # Inisialisasi database dan cache
│   │   ├── model                  # Struktur dan wrapper response data
│   │   ├── security               # Autentikasi dan otorisasi akses
│   │   ├── service                # Business logic / layer layanan
│   │   ├── template               # Template pesan
│   │   ├── utils                  # Kumpulan utility
│   │   └── index.js               # Entry point aplikasi
│   ├── package.json               # Dependency project
│   └── wrangler.toml              # Konfigurasi project
│
├── mail-vue                       # Frontend Vue
│   ├── src
│   │   ├── axios                  # Konfigurasi Axios
│   │   ├── components             # Custom components
│   │   ├── echarts                # Import komponen ECharts
│   │   ├── i18n                   # Internasionalisasi bahasa
│   │   ├── init                   # Inisialisasi aplikasi
│   │   ├── layout                 # Komponen layout utama
│   │   ├── perm                   # Manajemen permission
│   │   ├── request                # API requests
│   │   ├── router                 # Konfigurasi routing
│   │   ├── store                  # Global state management
│   │   ├── utils                  # Kumpulan utility
│   │   ├── views                  # Komponen halaman
│   │   ├── App.vue                # Root component
│   │   ├── main.js                # Entry point JavaScript
│   │   └── style.css              # Global CSS
│   ├── package.json               # Dependency project
│   └── env.release                # Konfigurasi environment
```

## Lisensi

Project ini pakai lisensi [MIT](LICENSE).
