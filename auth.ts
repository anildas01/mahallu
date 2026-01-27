import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import { authConfig } from './auth.config';
import { z } from 'zod';

export const { auth, signIn, signOut } = NextAuth({
    ...authConfig,
    providers: [
        Credentials({
            async authorize(credentials) {
                const parsedCredentials = z
                    .object({ username: z.string(), password: z.string().min(6) })
                    .safeParse(credentials);

                if (parsedCredentials.success) {
                    const { username, password } = parsedCredentials.data;
                    // Simple check against env variables
                    // Default to 'admin' / 'admin123' if not set, for safety against lockouts during dev
                    // IN PRODUCTION: ALWAYS SET THESE ENV VARS
                    const adminUser = process.env.ADMIN_USER || 'admin';
                    const adminPass = process.env.ADMIN_PASSWORD || 'admin123';

                    if (username === adminUser && password === adminPass) {
                        return { id: "1", name: "Admin", email: "admin@mahallu.fund" };
                    }
                }

                console.log('Invalid credentials');
                return null;
            },
        }),
    ],
});
