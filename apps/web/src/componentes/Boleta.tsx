import type { Empresa, Venta } from '../api.ts';
import { cantidad, fechaHora, MEDIOS, pesos } from '../formato.ts';

export function Boleta({ venta: v, empresa }: { venta: Venta; empresa: Empresa }) {
  return (
    <div className="papel">
      <div className="receipt">
        <div className="c">
          <b>{empresa.razon_social.toUpperCase()}</b>
          <br />
          RUT {empresa.rut}
          <br />
          {empresa.giro}
          <br />
          {empresa.direccion}, {empresa.comuna}
        </div>
        {!empresa.boleta.valida_ante_sii && (
          <div className="stamp">
            DOCUMENTO DE DEMOSTRACIÓN
            <br />
            NO VÁLIDO COMO BOLETA ELECTRÓNICA ANTE EL SII
          </div>
        )}
        <div className="row">
          <span>Boleta n.º {v.folio}</span>
          <span>{fechaHora(v.creado_en)}</span>
        </div>
        <div>
          Atendió: {v.cajero} · {v.caja}
        </div>
        <hr />
        {v.lineas.map((l, i) => (
          <div key={i}>
            <div>{l.nombre}</div>
            <div className="row">
              <span>
                &nbsp;&nbsp;{cantidad(l.cantidad)} x {pesos(l.precio_unitario)}
              </span>
              <span>{pesos(l.subtotal)}</span>
            </div>
          </div>
        ))}
        <hr />
        <div className="row">
          <span>Neto</span>
          <span>{pesos(v.neto)}</span>
        </div>
        <div className="row">
          <span>IVA 19%</span>
          <span>{pesos(v.iva)}</span>
        </div>
        <div className="row tt">
          <span>Total</span>
          <span>{pesos(v.total)}</span>
        </div>
        {v.ajuste_redondeo !== 0 && (
          <>
            <div className="row">
              <span>Redondeo efectivo</span>
              <span>{pesos(v.ajuste_redondeo)}</span>
            </div>
            <div className="row tt">
              <span>Total a pagar</span>
              <span>{pesos(v.a_cobrar)}</span>
            </div>
          </>
        )}
        <hr />
        <div className="row">
          <span>{MEDIOS[v.medio_pago]}</span>
          <span>{pesos(v.recibido ?? v.a_cobrar)}</span>
        </div>
        {v.medio_pago === 'efectivo' ? (
          <div className="row tt">
            <span>Vuelto</span>
            <span>{pesos(v.vuelto ?? 0)}</span>
          </div>
        ) : (
          v.codigo_autorizacion && <div>Autorización {v.codigo_autorizacion}</div>
        )}
        {v.estado === 'anulada' && (
          <div className="stamp">
            ANULADA CON NOTA DE CRÉDITO N.º {v.nota_credito_folio}
            <br />
            {v.motivo_anulacion}
          </div>
        )}
        <div className="ted">{empresa.boleta.valida_ante_sii ? 'Timbre electrónico SII' : 'Aquí va el timbre electrónico del SII'}</div>
      </div>
    </div>
  );
}
