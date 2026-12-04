import React, { useState } from 'react';
import {
  Camera,
  CheckCircle2,
  KeyRound,
  Loader2,
  Lock,
  MessageCircle,
  Server,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { adminChangePassword, adminCreateUser } from '../../lib/supabase';
import type { AdminUser } from '../../types';

interface SettingsPanelProps {
  token: string;
  currentAdmin: AdminUser;
  admins: AdminUser[];
  examsCount: number;
  questionsCount: number;
  onDataChanged: () => Promise<void>;
}

export const SettingsPanel: React.FC<SettingsPanelProps> = ({
  token,
  currentAdmin,
  admins,
  examsCount,
  questionsCount,
  onDataChanged,
}) => {
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newRole, setNewRole] = useState<'reclutador' | 'psicologo' | 'superadmin'>('reclutador');
  const [newEmail, setNewEmail] = useState('');
  const [creatingUser, setCreatingUser] = useState(false);
  const [userFeedback, setUserFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  const [currentPwd, setCurrentPwd] = useState('');
  const [nextPwd, setNextPwd] = useState('');
  const [changingPwd, setChangingPwd] = useState(false);
  const [pwdFeedback, setPwdFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  const handleCreateAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setUserFeedback(null);
    setCreatingUser(true);
    try {
      await adminCreateUser(token, {
        username: newUsername.trim(),
        password: newPassword,
        full_name: newFullName.trim(),
        role: newRole,
        email: newEmail.trim() || undefined,
      });
      setNewUsername('');
      setNewPassword('');
      setNewFullName('');
      setNewEmail('');
      setUserFeedback({ type: 'ok', msg: 'Usuario administrador creado correctamente.' });
      await onDataChanged();
    } catch (err) {
      setUserFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Error al crear usuario.',
      });
    } finally {
      setCreatingUser(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdFeedback(null);
    setChangingPwd(true);
    try {
      await adminChangePassword(token, currentPwd, nextPwd);
      setCurrentPwd('');
      setNextPwd('');
      setPwdFeedback({ type: 'ok', msg: 'Contraseña actualizada correctamente.' });
    } catch (err) {
      setPwdFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'No se pudo cambiar la contraseña.',
      });
    } finally {
      setChangingPwd(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Corporate Platform Status Overview */}
      <section className="corp-card rounded-md p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded bg-black text-white flex items-center justify-center shrink-0">
              <Server className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm font-semibold text-black">
                  Plataforma Corporativa de Evaluación Activa
                </h2>
                <span className="inline-flex items-center gap-1 rounded bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold text-emerald-900">
                  <CheckCircle2 className="w-3 h-3 text-emerald-700" />
                  Operativo
                </span>
              </div>
              <p className="text-xs text-zinc-500 mt-1">
                Infraestructura en la nube con respaldo automático y acceso cifrado · Ecuador (+593)
              </p>
            </div>
          </div>

          <div className="flex gap-3 text-xs tabular-nums">
            <div className="rounded bg-zinc-50 border border-zinc-200 px-4 py-2 text-center">
              <p className="text-zinc-500 text-[11px]">Exámenes</p>
              <p className="text-base font-bold text-black">{examsCount}</p>
            </div>
            <div className="rounded bg-zinc-50 border border-zinc-200 px-4 py-2 text-center">
              <p className="text-zinc-500 text-[11px]">Preguntas</p>
              <p className="text-base font-bold text-black">{questionsCount}</p>
            </div>
            <div className="rounded bg-zinc-50 border border-zinc-200 px-4 py-2 text-center">
              <p className="text-zinc-500 text-[11px]">Equipo RRHH</p>
              <p className="text-base font-bold text-black">{admins.length}</p>
            </div>
          </div>
        </div>
      </section>

      {/* Admin Users + Change Password */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="corp-card rounded-md p-6 space-y-5">
          <div>
            <h3 className="text-sm font-semibold text-black flex items-center gap-2">
              <ShieldCheck className="w-4 h-4" />
              Usuarios Administradores RRHH
            </h3>
            <p className="text-xs text-zinc-500 mt-0.5">
              Personal autorizado para consultar expedientes psicométricos y administrar vacantes
            </p>
          </div>

          <div className="space-y-2">
            {admins.map((ad) => (
              <div
                key={ad.id}
                className="rounded bg-zinc-50 border border-zinc-200 px-4 py-3 flex items-center justify-between gap-3"
              >
                <div>
                  <p className="text-xs font-semibold text-black">
                    {ad.full_name}{' '}
                    {ad.id === currentAdmin.id && (
                      <span className="text-[10px] text-zinc-500 font-normal ml-1">(Sesión actual)</span>
                    )}
                  </p>
                  <p className="text-[11px] text-zinc-500 mt-0.5">
                    Usuario: <span className="font-mono text-zinc-900 font-medium">{ad.username}</span> · Rol:{' '}
                    <span className="capitalize">{ad.role}</span>
                  </p>
                </div>
                <span className="rounded bg-black text-white px-2 py-0.5 text-[10px] font-medium">
                  Activo
                </span>
              </div>
            ))}
          </div>

          <form onSubmit={handleCreateAdmin} className="pt-4 border-t border-zinc-200 space-y-3">
            <p className="text-xs font-semibold text-black flex items-center gap-1.5">
              <UserPlus className="w-3.5 h-3.5" />
              Agregar nuevo integrante RRHH
            </p>
            {userFeedback && (
              <div
                className={`rounded p-2.5 text-xs border ${
                  userFeedback.type === 'ok'
                    ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                    : 'bg-red-50 text-red-900 border-red-200'
                }`}
              >
                {userFeedback.msg}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                required
                value={newFullName}
                onChange={(e) => setNewFullName(e.target.value)}
                placeholder="Nombre completo *"
                className="corp-input rounded px-3 py-2 text-xs"
              />
              <input
                type="text"
                required
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                placeholder="Usuario de acceso *"
                className="corp-input rounded px-3 py-2 text-xs"
              />
              <input
                type="password"
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Contraseña (mín. 6 caracteres) *"
                className="corp-input rounded px-3 py-2 text-xs"
              />
              <select
                value={newRole}
                onChange={(e) =>
                  setNewRole(e.target.value as 'reclutador' | 'psicologo' | 'superadmin')
                }
                className="corp-input rounded px-3 py-2 text-xs"
              >
                <option value="reclutador">Reclutador RRHH</option>
                <option value="psicologo">Psicólogo Organizacional</option>
                <option value="superadmin">Superadministrador</option>
              </select>
            </div>
            <button
              type="submit"
              disabled={creatingUser}
              className="corp-btn-primary rounded px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              {creatingUser && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Crear Usuario
            </button>
          </form>
        </div>

        {/* Change Password */}
        <div className="corp-card rounded-md p-6 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-black flex items-center gap-2">
              <KeyRound className="w-4 h-4" />
              Seguridad de Cuenta ({currentAdmin.username})
            </h3>
            <p className="text-xs text-zinc-500 mt-0.5">
              Las credenciales de acceso se almacenan cifradas bajo estándares corporativos de seguridad.
            </p>
          </div>

          <form onSubmit={handleChangePassword} className="space-y-3.5">
            {pwdFeedback && (
              <div
                className={`rounded p-3 text-xs border ${
                  pwdFeedback.type === 'ok'
                    ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                    : 'bg-red-50 text-red-900 border-red-200'
                }`}
              >
                {pwdFeedback.msg}
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1">Contraseña actual</label>
              <input
                type="password"
                required
                value={currentPwd}
                onChange={(e) => setCurrentPwd(e.target.value)}
                className="corp-input w-full rounded px-3.5 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1">Nueva contraseña</label>
              <input
                type="password"
                required
                minLength={6}
                value={nextPwd}
                onChange={(e) => setNextPwd(e.target.value)}
                className="corp-input w-full rounded px-3.5 py-2 text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={changingPwd}
              className="corp-btn-primary rounded px-5 py-2 text-xs font-semibold inline-flex items-center gap-2"
            >
              {changingPwd && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Actualizar Contraseña
            </button>
          </form>
        </div>
      </section>

      {/* Active Corporate Supervision & Security Policies */}
      <section className="corp-card rounded-md p-6 space-y-4">
        <div className="pb-3 border-b border-zinc-200">
          <h3 className="text-sm font-semibold text-black">
            Protocolos de Seguridad y Supervisión Activos
          </h3>
          <p className="text-xs text-zinc-500 mt-0.5">
            Controles automáticos vigentes en todas las evaluaciones de selección
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="rounded bg-zinc-50 border border-zinc-200 p-4 flex items-start gap-3">
            <Camera className="w-4 h-4 text-black shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-black">Cámara frontal obligatoria y detección de enfoque</p>
              <p className="text-zinc-600 mt-1 leading-relaxed">
                Ninguna postulante puede iniciar o continuar un examen sin permiso de cámara activo. Se registran
                capturas periódicas, alertas de cámara tapada y desvíos prolongados.
              </p>
            </div>
          </div>

          <div className="rounded bg-zinc-50 border border-zinc-200 p-4 flex items-start gap-3">
            <ShieldAlert className="w-4 h-4 text-black shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-black">Control anti-abandono (Regla de 2 oportunidades)</p>
              <p className="text-zinc-600 mt-1 leading-relaxed">
                Al salir de la pestaña o cambiar de aplicación una vez se emite advertencia formal; a la segunda
                infracción el examen se cierra y envía automáticamente.
              </p>
            </div>
          </div>

          <div className="rounded bg-zinc-50 border border-zinc-200 p-4 flex items-start gap-3">
            <Lock className="w-4 h-4 text-black shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-black">Protección contra copiado y respuestas externas</p>
              <p className="text-zinc-600 mt-1 leading-relaxed">
                Selección de enunciados, clic derecho, atajos de copiado y pegado de texto en casos prácticos quedan
                deshabilitados y registrados en el expediente.
              </p>
            </div>
          </div>

          <div className="rounded bg-zinc-50 border border-zinc-200 p-4 flex items-start gap-3">
            <MessageCircle className="w-4 h-4 text-black shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-black">Invitaciones WhatsApp normalizadas para Ecuador (+593)</p>
              <p className="text-zinc-600 mt-1 leading-relaxed">
                Todos los números locales ingresados con 0 inicial se convierten automáticamente al formato
                internacional +593 para abrir chats directos sin errores.
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
