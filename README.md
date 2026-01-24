# Mahallu Fund Management System

A comprehensive web application designed to manage Mahallu funds, member directories, and monthly collections efficiently. Built with Next.js, Prisma, and PostgreSQL.

## Features

### 1. Member Management
*   **Directory:** Maintain a complete list of members with contact details, house names, and family info.
*   **Status Tracking:** Track active/inactive members.
*   **Detailed Profiles:** View individual member history, payment logs, and personal details.

### 2. Collection & Payments
*   **Monthly Collections:** Streamlined interface to view and collect monthly dues.
*   **Pending Dues:** dedicated view to see members with outstanding payments.
*   **Partial Payments:** Support for partial payments towards monthly dues.
*   **Payment History:** Complete history of all transactions with dates and remarks.

### 3. Financial Reporting
*   **Monthly Reports:** Detailed breakdown of expected vs. collected amounts for any given month.
*   **Yearly Overview:** High-level view of financial performance across the year.
*   **Data Visualization:** Clear indicators for paid, pending, and partial statuses.
*   **Export Ready:** Structured data that can be easily reviewed.

### 4. Search & Filtering
*   **Global Search:** Find members by name, phone number, or house name.
*   **Advanced Filters:** Filter collections by month and year to track specific periods.

## Tech Stack

*   **Framework:** [Next.js 14](https://nextjs.org/) (App Router)
*   **Database:** PostgreSQL
*   **ORM:** [Prisma](https://www.prisma.io/)
*   **UI Components:** [Shadcn/ui](https://ui.shadcn.com/)
*   **Styling:** Tailwind CSS

## Getting Started

### Prerequisites

*   Node.js 18+
*   PostgreSQL installed and running

### Installation

1.  **Clone the repository:**
    ```bash
    git clone https://github.com/yourusername/mahallu-fund.git
    cd mahallu-fund
    ```

2.  **Install dependencies:**
    ```bash
    npm install
    # or
    pnpm install
    ```

3.  **Environment Setup:**
    Create a `.env` file in the root directory and add your database connection string:
    ```env
    DATABASE_URL="postgresql://user:password@localhost:5432/mahallu_fund?schema=public"
    ```

4.  **Database Setup:**
    Run migrations to set up your database schema:
    ```bash
    npx prisma migrate dev
    ```

5.  **Run the development server:**
    ```bash
    npm run dev
    # or
    pnpm dev
    ```

    Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

## Usage

*   **Dashboard:** Overview of key metrics.
*   **Members:** Add new members or edit existing ones.
*   **Collections:** "Pending Collections" tab shows who owes money. Use the filters to check specific months.
*   **Reports:** accurate financial reports for auditing.

## License

This project is licensed under the MIT License.
