import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { Session, User } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { detachPush, syncPushForUser } from '@/lib/push';

interface AuthContextType {
  session: Session | null;
  user: User | null;
  userProfile: {
    id: string;
    user_id: string;
    name: string;
    email: string;
    username?: string | null;
    role: 'admin' | 'supervisor' | 'technician' | 'bodeguero' | 'secretaria' | 'pantalla';
    active: boolean;
  } | null;
  loading: boolean;
  /** Hay sesión, pero no se pudo cargar el perfil (sin internet, por ejemplo). */
  profileFailed: boolean;
  retryProfile: () => void;
  signIn: (identifier: string, password: string) => Promise<{ error: Error | null }>;
  signUp: (email: string, password: string, name: string) => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<AuthContextType['userProfile']>(null);
  const [loading, setLoading] = useState(true);
  const [profileFailed, setProfileFailed] = useState(false);

  const fetchUserProfile = async (userId: string) => {
    setProfileFailed(false);
    try {
      const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle();

      if (profileError) throw profileError;
      if (!profile) {
        setUserProfile(null);
        setProfileFailed(true);
        return;
      }

      const { data: roleData, error: roleError } = await supabase
        .from('user_roles')
        .select('role')
        .eq('user_id', userId)
        .maybeSingle();

      if (roleError) throw roleError;

      setUserProfile({
        ...profile,
        role: (roleData?.role as 'admin' | 'supervisor' | 'technician' | 'bodeguero' | 'secretaria' | 'pantalla') || 'technician',
      });
    } catch (error) {
      console.error('Error fetching profile:', error);
      // Si ya estaba cargado (corte breve de internet), se mantiene para no sacarlo de donde está
      setUserProfile(prev => (prev?.user_id === userId ? prev : null));
      setProfileFailed(true);
    }
  };

  useEffect(() => {
    // Set up auth state listener
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event, session) => {
        setSession(session);
        setUser(session?.user ?? null);

        if (session?.user) {
          // Defer profile fetch to avoid deadlock
          setTimeout(() => {
            fetchUserProfile(session.user.id);
            if (event === 'SIGNED_IN') syncPushForUser();
          }, 0);
        } else {
          setUserProfile(null);
        }
      }
    );

    // Check for existing session
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setUser(session?.user ?? null);
      
      if (session?.user) {
        fetchUserProfile(session.user.id);
      }
      setLoading(false);
    });

    return () => subscription.unsubscribe();
  }, []);

  /** Acepta nombre de usuario (jperez) o correo (jperez@fesa.cl). */
  const signIn = async (identifier: string, password: string) => {
    const id = identifier.trim();
    try {
      if (id.includes('@')) {
        const { error } = await supabase.auth.signInWithPassword({ email: id, password });
        return { error: error ? new Error(error.message === 'Invalid login credentials' ? 'Usuario o contraseña incorrectos' : error.message) : null };
      }
      // Con usuario: el servidor busca el correo e inicia la sesión
      const res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: id, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return { error: new Error(data.error || 'No se pudo ingresar') };
      const { error } = await supabase.auth.setSession({
        access_token: data.access_token,
        refresh_token: data.refresh_token,
      });
      return { error: error ? new Error(error.message) : null };
    } catch {
      return { error: new Error('Sin conexión. Revisa internet e intenta de nuevo.') };
    }
  };

  const signUp = async (email: string, password: string, name: string) => {
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: typeof window !== 'undefined' ? `${window.location.origin}/` : undefined,
        data: { name },
      },
    });
    return { error: error as Error | null };
  };

  const signOut = async () => {
    await detachPush();
    await supabase.auth.signOut();
    setSession(null);
    setUser(null);
    setUserProfile(null);
  };

  return (
    <AuthContext.Provider value={{
      session,
      user,
      userProfile,
      loading,
      profileFailed,
      retryProfile: () => { if (user) fetchUserProfile(user.id); },
      signIn,
      signUp,
      signOut,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
