import React, { useState, useEffect, useMemo } from 'react';
import {
  ClipboardList,
  Package,
  Image as ImageIcon,
  Settings,
  Store,
  LogOut,
  Menu,
  X,
  Plus,
  Search,
  RefreshCw,
  Check,
  Camera,
  ExternalLink,
  Trash2,
  Star,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Layers,
  Pencil,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import FramedProductImage from './FramedProductImage';
import {
  parseImageFraming,
  encodeImageFraming,
  MIN_IMAGE_ZOOM,
  MAX_IMAGE_ZOOM,
  MIN_IMAGE_OFFSET_Y,
  MAX_IMAGE_OFFSET_Y,
} from '../lib/imageFraming';
import {
  PACK_PRESETS,
  parsePackMeta,
  encodePackMeta,
  isPackProduct,
  calculatePackStock,
  buildPackSku,
  findBaseProductForPack,
  resolveEffectivePackStocks,
} from '../../shared/packRules';

const generateFileName = (prefix) => `${prefix}-${Date.now()}.webp`;

const ORDER_STATUSES = [
  { value: 'pendiente', label: 'Pendiente', cls: 'text-amber-800 bg-amber-50 border-amber-200' },
  { value: 'pagado', label: 'Pagado', cls: 'text-blue-800 bg-blue-50 border-blue-200' },
  { value: 'despachado', label: 'Despachado', cls: 'text-indigo-800 bg-indigo-50 border-indigo-200' },
  { value: 'entregado', label: 'Entregado', cls: 'text-[#1e3a2f] bg-[#1e3a2f]/10 border-[#1e3a2f]/30' },
  { value: 'cancelado', label: 'Cancelado', cls: 'text-red-700 bg-red-50 border-red-200' },
];

const formatPrice = (value) =>
  new Intl.NumberFormat('es-VE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value) || 0);

export default function AdminPanel({ onBack }) {
  const [activeTab, setActiveTab] = useState('pedidos'); // 'pedidos' | 'inventario' | 'banners' | 'config'
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [statusNotice, setStatusNotice] = useState('');

  // Data state
  const [orders, setOrders] = useState([]);
  const [orderDetails, setOrderDetails] = useState([]);
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [banners, setBanners] = useState([]);
  const [paymentMethods, setPaymentMethods] = useState([]);
  const [configRows, setConfigRows] = useState([]);

  // Orders filter
  const [orderStatusFilter, setOrderStatusFilter] = useState('todos');

  // Inventory filters & edits
  const [search, setSearch] = useState('');
  const [selectedCat, setSelectedCat] = useState('Todas');
  const [tempPrices, setTempPrices] = useState({});
  const [uploadingSku, setUploadingSku] = useState(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isSavingProd, setIsSavingProd] = useState(false);
  const [newProd, setNewProd] = useState({
    sku: '',
    nombre: '',
    descripcion: '',
    precio_usd: '',
    stock: '',
    categoria_id: '',
    imagen_url: '',
    imagen_zoom: 1,
    imagen_offset_y: 0,
  });

  // Photo framing / zoom editor modal state
  const [photoEditor, setPhotoEditor] = useState(null);
  const [savingPhotoFrame, setSavingPhotoFrame] = useState(false);
  const [showFrameGuides, setShowFrameGuides] = useState(true);

  // Linked packs (Cajas / Six Packs) state
  const [onlyPacksFilter, setOnlyPacksFilter] = useState(false);
  const [packModal, setPackModal] = useState(null);
  const [packBaseSearch, setPackBaseSearch] = useState('');
  const [savingPack, setSavingPack] = useState(false);
  const [uploadingPackPhoto, setUploadingPackPhoto] = useState(false);

  // Fina sync status
  const [finaStatus, setFinaStatus] = useState({ finaConfigured: false, tenantId: 'bbtiendadelicores' });
  const [finaEndpoint, setFinaEndpoint] = useState('');
  const [syncingFina, setSyncingFina] = useState(false);

  // Banner form state
  const [isBannerModalOpen, setIsBannerModalOpen] = useState(false);
  const [savingBanner, setSavingBanner] = useState(false);
  const [newBanner, setNewBanner] = useState({
    titulo: '',
    subtitulo: '',
    etiqueta: '',
    texto_cta: 'Explorar',
    imagen_url: '',
    enlace_tipo: 'categoria',
    enlace_valor: '',
    orden: 1,
  });

  // Config & payment edits
  const [configEdits, setConfigEdits] = useState({});
  const [newPaymentName, setNewPaymentName] = useState('');

  const showNotice = (msg, persist = false) => {
    setStatusNotice(msg);
    if (!persist) {
      setTimeout(() => setStatusNotice(''), 4500);
    }
  };

  useEffect(() => {
    const loadAll = async () => {
      try {
        const [ordRes, detRes, prodRes, catRes, banRes, payRes, cfgRes, finaRes] = await Promise.all([
          supabase.from('pedidos').select('*').order('creado_en', { ascending: false }),
          supabase.from('detalles_pedido').select('*'),
          supabase.from('productos').select('*').order('nombre'),
          supabase.from('categorias').select('*').order('nombre'),
          supabase.from('banners').select('*').order('orden'),
          supabase.from('metodos_pago_info').select('*'),
          supabase.from('configuracion').select('*'),
          fetch('/api/fina/status').then((r) => (r.ok ? r.json() : null)).catch(() => null),
        ]);

        if (ordRes?.data) setOrders(ordRes.data);
        if (detRes?.data) setOrderDetails(detRes.data);
        if (prodRes?.data) setProducts(prodRes.data);
        if (catRes?.data) setCategories(catRes.data);
        if (banRes?.data) setBanners(banRes.data);
        if (payRes?.data) setPaymentMethods(payRes.data);
        if (cfgRes?.data) {
          setConfigRows(cfgRes.data);
          const map = {};
          cfgRes.data.forEach((r) => {
            map[r.clave] = r.valor;
          });
          setConfigEdits(map);
        }
        if (finaRes) setFinaStatus(finaRes);
      } catch (err) {
        console.error('Error cargando panel admin:', err);
      } finally {
        setLoading(false);
      }
    };

    loadAll();

    const intervalId = setInterval(async () => {
      try {
        await fetch('/api/fina/sync?auto=1').catch(() => null);
        const [finaRes, prodRes] = await Promise.all([
          fetch('/api/fina/status').then((r) => (r.ok ? r.json() : null)).catch(() => null),
          supabase.from('productos').select('*').order('nombre'),
        ]);
        if (finaRes) setFinaStatus(finaRes);
        if (prodRes?.data) setProducts(prodRes.data);
      } catch {
        // ignore silent poll error
      }
    }, 60000);

    return () => clearInterval(intervalId);
  }, []);

  const compressImage = (file) =>
    new Promise((resolve) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = (event) => {
        const img = new Image();
        img.src = event.target.result;
        img.onload = () => {
          const canvas = document.createElement('canvas');
          const MAX_WIDTH = 1000;
          let { width, height } = img;
          if (width > MAX_WIDTH) {
            height *= MAX_WIDTH / width;
            width = MAX_WIDTH;
          }
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);
          canvas.toBlob((blob) => resolve(blob), 'image/webp', 0.78);
        };
      };
    });

  const handleProductUpload = async (e, sku, isNew = false) => {
    const rawFile = e.target.files?.[0];
    if (!rawFile) return;
    if (!isNew) setUploadingSku(sku);
    else setIsSavingProd(true);

    try {
      const compressedBlob = await compressImage(rawFile);
      const fileName = generateFileName(sku);
      const { error: storageError } = await supabase.storage
        .from('fotos-productos')
        .upload(fileName, compressedBlob, { contentType: 'image/webp' });
      if (storageError) throw storageError;

      const {
        data: { publicUrl },
      } = supabase.storage.from('fotos-productos').getPublicUrl(fileName);

      if (isNew) {
        setNewProd((prev) => ({
          ...prev,
          imagen_url: publicUrl,
          imagen_zoom: 1,
          imagen_offset_y: 0,
        }));
      } else {
        await supabase.from('productos').update({ imagen_url: publicUrl }).eq('sku', sku);
        setProducts((prev) => prev.map((p) => (p.sku === sku ? { ...p, imagen_url: publicUrl } : p)));
        showNotice('Imagen actualizada. Usa el botón de zoom para ajustar su tamaño.');
      }
    } catch (err) {
      showNotice(`Error subiendo imagen: ${err.message}`);
    } finally {
      setUploadingSku(null);
      setIsSavingProd(false);
    }
  };

  const openPhotoEditor = (product) => {
    if (!product?.imagen_url) return;
    const { zoom, offsetY } = parseImageFraming(product.imagen_url);
    setPhotoEditor({
      sku: product.sku,
      nombre: product.nombre,
      precio_usd: product.precio_usd,
      imagen_url: product.imagen_url,
      zoom,
      offsetY,
    });
  };

  const handleSavePhotoFrame = async () => {
    if (!photoEditor) return;
    setSavingPhotoFrame(true);
    try {
      const nextUrl = encodeImageFraming(
        photoEditor.imagen_url,
        photoEditor.zoom,
        photoEditor.offsetY
      );
      const { error } = await supabase
        .from('productos')
        .update({ imagen_url: nextUrl })
        .eq('sku', photoEditor.sku);
      if (error) throw error;

      setProducts((prev) =>
        prev.map((p) => (p.sku === photoEditor.sku ? { ...p, imagen_url: nextUrl } : p))
      );
      setPhotoEditor(null);
      showNotice(`Tamaño de foto guardado (${Math.round(photoEditor.zoom * 100)}%).`);
    } catch (err) {
      showNotice(`Error guardando tamaño de foto: ${err.message}`);
    } finally {
      setSavingPhotoFrame(false);
    }
  };

  const handleBannerUpload = async (e) => {
    const rawFile = e.target.files?.[0];
    if (!rawFile) return;
    setSavingBanner(true);
    try {
      const compressedBlob = await compressImage(rawFile);
      const fileName = generateFileName('banner');
      const { error: storageError } = await supabase.storage
        .from('fotos-productos')
        .upload(fileName, compressedBlob, { contentType: 'image/webp' });
      if (storageError) throw storageError;
      const {
        data: { publicUrl },
      } = supabase.storage.from('fotos-productos').getPublicUrl(fileName);
      setNewBanner((prev) => ({ ...prev, imagen_url: publicUrl }));
    } catch (err) {
      showNotice(`Error subiendo banner: ${err.message}`);
    } finally {
      setSavingBanner(false);
    }
  };

  const handleConfirmPrice = async (sku) => {
    const price = parseFloat(tempPrices[sku]);
    if (Number.isNaN(price) || price < 0) return;
    try {
      await supabase
        .from('productos')
        .update({ precio_usd: price, precio_bloqueado: true })
        .eq('sku', sku);
      setProducts((prev) =>
        prev.map((p) => (p.sku === sku ? { ...p, precio_usd: price, precio_bloqueado: true } : p))
      );
      setTempPrices((prev) => {
        const next = { ...prev };
        delete next[sku];
        return next;
      });
      showNotice(`Precio de ${sku} fijado manualmente.`);
    } catch (err) {
      showNotice(`Error guardando precio: ${err.message}`);
    }
  };

  const toggleProductField = async (sku, field, currentVal) => {
    const nextVal = !currentVal;
    await supabase.from('productos').update({ [field]: nextVal }).eq('sku', sku);
    setProducts((prev) => prev.map((p) => (p.sku === sku ? { ...p, [field]: nextVal } : p)));
  };

  const handleCreateProduct = async (e) => {
    e.preventDefault();
    setIsSavingProd(true);
    try {
      const record = {
        sku: newProd.sku.trim().toUpperCase(),
        nombre: newProd.nombre.trim(),
        descripcion: newProd.descripcion.trim(),
        precio_usd: parseFloat(newProd.precio_usd) || 0,
        stock: parseInt(newProd.stock, 10) || 0,
        categoria_id: newProd.categoria_id,
        imagen_url: newProd.imagen_url
          ? encodeImageFraming(newProd.imagen_url, newProd.imagen_zoom, newProd.imagen_offset_y)
          : '',
        precio_bloqueado: false,
        destacado: false,
        activo: true,
      };
      const { error } = await supabase.from('productos').insert([record]);
      if (error) throw error;
      setProducts((prev) => [...prev, record].sort((a, b) => a.nombre.localeCompare(b.nombre)));
      setNewProd({
        sku: '',
        nombre: '',
        descripcion: '',
        precio_usd: '',
        stock: '',
        categoria_id: '',
        imagen_url: '',
        imagen_zoom: 1,
        imagen_offset_y: 0,
      });
      setIsCreateOpen(false);
      showNotice(`Producto ${record.sku} creado.`);
    } catch (err) {
      showNotice(`Error creando producto: ${err.message}`);
    } finally {
      setIsSavingProd(false);
    }
  };

  const suggestPackName = (presetKey, units, baseName) => {
    if (!baseName) return '';
    const presetObj = PACK_PRESETS.find((pr) => pr.key === presetKey);
    if (presetObj && presetKey !== 'custom') {
      return `${presetObj.namePrefix}${baseName.toUpperCase()}`;
    }
    return `PACK ${units} UNDS - ${baseName.toUpperCase()}`;
  };

  const openCreatePackModal = () => {
    setPackBaseSearch('');
    setPackModal({
      editingSku: null,
      preset: 'caja_lata',
      units: 24,
      base_sku: '',
      base_name: '',
      nombre: '',
      nameManuallyEdited: false,
      categoria_id: '',
      precio_usd: '',
      imagen_url: '',
      imagen_zoom: 1,
      imagen_offset_y: 0,
    });
  };

  const openEditPackModal = (product) => {
    const meta = parsePackMeta(product.descripcion);
    if (!meta) return;
    const baseProd = findBaseProductForPack(meta, products);
    const frame = parseImageFraming(product.imagen_url);
    setPackBaseSearch('');
    setPackModal({
      editingSku: product.sku,
      preset: meta.preset || 'custom',
      units: meta.units,
      base_sku: baseProd?.sku || meta.base_sku,
      base_name: baseProd?.nombre || meta.base_name,
      nombre: product.nombre,
      nameManuallyEdited: true,
      categoria_id: product.categoria_id || baseProd?.categoria_id || '',
      precio_usd: Number(product.precio_usd || 0).toFixed(2),
      imagen_url: frame.src || '',
      imagen_zoom: frame.zoom,
      imagen_offset_y: frame.offsetY,
    });
  };

  const handlePackPhotoUpload = async (e) => {
    const rawFile = e.target.files?.[0];
    if (!rawFile || !packModal) return;
    setUploadingPackPhoto(true);
    try {
      const compressedBlob = await compressImage(rawFile);
      const fileName = generateFileName(packModal.editingSku || 'pack');
      const { error: storageError } = await supabase.storage
        .from('fotos-productos')
        .upload(fileName, compressedBlob, { contentType: 'image/webp' });
      if (storageError) throw storageError;

      const {
        data: { publicUrl },
      } = supabase.storage.from('fotos-productos').getPublicUrl(fileName);
      setPackModal((prev) =>
        prev ? { ...prev, imagen_url: publicUrl, imagen_zoom: 1, imagen_offset_y: 0 } : prev
      );
    } catch (err) {
      showNotice(`Error subiendo foto del pack: ${err.message}`);
    } finally {
      setUploadingPackPhoto(false);
    }
  };

  const handleSavePack = async (e) => {
    e.preventDefault();
    if (!packModal) return;

    const units = Math.max(2, Math.floor(Number(packModal.units) || 0));
    const baseProd = products.find(
      (p) => !isPackProduct(p) && String(p.sku || '') === String(packModal.base_sku || '')
    );
    if (!baseProd) {
      showNotice('Selecciona el producto base de Fina para calcular el stock automáticamente.');
      return;
    }

    const price = parseFloat(packModal.precio_usd);
    if (Number.isNaN(price) || price <= 0) {
      showNotice('Ingresa un precio válido en USD para este pack.');
      return;
    }

    const finalName = packModal.nombre.trim() || suggestPackName(packModal.preset, units, baseProd.nombre);
    const computedStock = calculatePackStock(baseProd.stock, units);
    const encodedDesc = encodePackMeta({
      base_sku: baseProd.sku,
      base_name: baseProd.nombre,
      units,
      preset: packModal.preset,
    });
    const finalImageUrl = packModal.imagen_url
      ? encodeImageFraming(packModal.imagen_url, packModal.imagen_zoom, packModal.imagen_offset_y)
      : '';
    const categoryId = packModal.categoria_id || baseProd.categoria_id || null;

    setSavingPack(true);
    try {
      if (packModal.editingSku) {
        const updates = {
          nombre: finalName,
          descripcion: encodedDesc,
          precio_usd: price,
          precio_bloqueado: true,
          stock: computedStock,
          categoria_id: categoryId,
          imagen_url: finalImageUrl || null,
          activo: true,
        };
        const { error } = await supabase
          .from('productos')
          .update(updates)
          .eq('sku', packModal.editingSku);
        if (error) throw error;

        setProducts((prev) =>
          prev
            .map((p) => (p.sku === packModal.editingSku ? { ...p, ...updates } : p))
            .sort((a, b) => a.nombre.localeCompare(b.nombre))
        );
        showNotice(
          `Pack "${finalName}" actualizado (${baseProd.stock} unds ÷ ${units} = ${computedStock} disp.).`
        );
      } else {
        const existingSkus = new Set(products.map((p) => String(p.sku || '').toLowerCase()));
        let candidateSku = buildPackSku(baseProd.sku, units);
        let suffix = 2;
        while (existingSkus.has(candidateSku.toLowerCase())) {
          candidateSku = `${buildPackSku(baseProd.sku, units)}-${suffix}`;
          suffix += 1;
        }

        const record = {
          sku: candidateSku,
          nombre: finalName,
          descripcion: encodedDesc,
          precio_usd: price,
          precio_bloqueado: true,
          stock: computedStock,
          categoria_id: categoryId,
          imagen_url: finalImageUrl || null,
          destacado: false,
          activo: true,
        };
        const { error } = await supabase.from('productos').insert([record]);
        if (error) throw error;

        setProducts((prev) => [...prev, record].sort((a, b) => a.nombre.localeCompare(b.nombre)));
        showNotice(
          `Pack "${finalName}" creado (${baseProd.stock} unds ÷ ${units} = ${computedStock} disp.).`
        );
      }
      setPackModal(null);
    } catch (err) {
      showNotice(`Error guardando pack: ${err.message}`);
    } finally {
      setSavingPack(false);
    }
  };

  const handleDeletePack = async (product) => {
    try {
      const { error } = await supabase.from('productos').delete().eq('sku', product.sku);
      if (error) {
        // Si tiene historial en pedidos, desactivar en lugar de borrar
        const { error: softErr } = await supabase
          .from('productos')
          .update({ activo: false, stock: 0 })
          .eq('sku', product.sku);
        if (softErr) throw softErr;
      }
      setProducts((prev) => prev.filter((p) => p.sku !== product.sku));
      showNotice(`Pack "${product.nombre}" eliminado.`);
    } catch (err) {
      showNotice(`Error eliminando pack: ${err.message}`);
    }
  };

  const handleFinaSync = async () => {
    setSyncingFina(true);
    try {
      const {
        data: { session: activeSession },
      } = await supabase.auth.getSession();
      const headers = { 'Content-Type': 'application/json' };
      if (activeSession?.access_token) {
        headers.Authorization = `Bearer ${activeSession.access_token}`;
      }
      const res = await fetch('/api/fina/sync', {
        method: 'POST',
        headers,
        body: JSON.stringify({ endpoint: finaEndpoint.trim() || undefined }),
      });
      const rawText = await res.text();
      let data = null;
      try {
        data = rawText ? JSON.parse(rawText) : null;
      } catch {
        data = null;
      }

      if (!res.ok || !data?.ok) {
        const snippet = rawText
          ? rawText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140)
          : '';
        const fallbackErr =
          res.status === 404
            ? 'Ruta /api/fina/sync no encontrada en el despliegue. Sube la carpeta /api y vercel.json a GitHub/Vercel.'
            : `Error del servidor (HTTP ${res.status})${snippet ? `: ${snippet}` : ''}`;
        showNotice(data?.error || fallbackErr, true);
      } else {
        const packMsg =
          data.totalPacks > 0 ? ` · ${data.totalPacks} packs recalculados` : '';
        showNotice(
          `Sincronización completa: ${data.synced} productos desde Fina${packMsg}.`
        );
        setFinaStatus((prev) => ({
          ...prev,
          lastSyncAt: data.lastSyncAt || new Date().toISOString(),
          lastSyncCount: data.synced,
          lastSyncError: null,
        }));
        const { data: refreshed } = await supabase.from('productos').select('*').order('nombre');
        if (refreshed) setProducts(refreshed);
      }
    } catch {
      showNotice('Error de red comunicando con el servidor Fina.');
    } finally {
      setSyncingFina(false);
    }
  };

  const handleOrderStatusChange = async (orderId, nextStatus) => {
    await supabase.from('pedidos').update({ estado: nextStatus }).eq('id', orderId);
    setOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, estado: nextStatus } : o)));
    showNotice(`Estado de orden actualizado a "${nextStatus}".`);
  };

  const handleCreateBanner = async (e) => {
    e.preventDefault();
    setSavingBanner(true);
    try {
      const record = {
        ...newBanner,
        orden: Number(newBanner.orden) || 1,
        activo: true,
      };
      const { data, error } = await supabase.from('banners').insert([record]).select();
      if (error) throw error;
      const inserted = data?.[0] || { ...record, id: `ban-${Date.now()}` };
      setBanners((prev) => [...prev, inserted].sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0)));
      setIsBannerModalOpen(false);
      setNewBanner({
        titulo: '',
        subtitulo: '',
        etiqueta: '',
        texto_cta: 'Explorar',
        imagen_url: '',
        enlace_tipo: 'categoria',
        enlace_valor: '',
        orden: 1,
      });
      showNotice('Banner creado.');
    } catch (err) {
      showNotice(`Error creando banner: ${err.message}`);
    } finally {
      setSavingBanner(false);
    }
  };

  const toggleBannerActive = async (id, current) => {
    await supabase.from('banners').update({ activo: !current }).eq('id', id);
    setBanners((prev) => prev.map((b) => (b.id === id ? { ...b, activo: !current } : b)));
  };

  const deleteBanner = async (id) => {
    await supabase.from('banners').delete().eq('id', id);
    setBanners((prev) => prev.filter((b) => b.id !== id));
    showNotice('Banner eliminado.');
  };

  const togglePaymentMethod = async (metodo, current) => {
    await supabase.from('metodos_pago_info').update({ activo: !current }).eq('metodo', metodo);
    setPaymentMethods((prev) =>
      prev.map((m) => (m.metodo === metodo ? { ...m, activo: !current } : m))
    );
  };

  const handleAddPaymentMethod = async (e) => {
    e.preventDefault();
    const label = newPaymentName.trim();
    if (!label) return;
    const record = {
      metodo: label,
      datos_transferencia: 'Coordinar datos por WhatsApp',
      activo: true,
    };
    await supabase.from('metodos_pago_info').upsert([record]);
    setPaymentMethods((prev) => [...prev.filter((m) => m.metodo !== label), record]);
    setNewPaymentName('');
    showNotice(`Método "${label}" agregado.`);
  };

  const handleSaveConfig = async (clave) => {
    const valor = configEdits[clave] ?? '';
    await supabase
      .from('configuracion')
      .upsert([{ clave, valor, ultima_actualizacion: new Date().toISOString() }]);
    setConfigRows((prev) => {
      const exists = prev.some((r) => r.clave === clave);
      if (exists) return prev.map((r) => (r.clave === clave ? { ...r, valor } : r));
      return [...prev, { clave, valor }];
    });
    showNotice(`Configuración "${clave}" guardada.`);
  };

  const activeEffectiveProducts = useMemo(
    () => resolveEffectivePackStocks(products.filter((p) => p.activo !== false)),
    [products]
  );

  const packCount = useMemo(
    () => activeEffectiveProducts.filter((p) => isPackProduct(p)).length,
    [activeEffectiveProducts]
  );

  const baseProductCandidates = useMemo(() => {
    const q = packBaseSearch.trim().toLowerCase();
    const beerCatIds = new Set(
      categories
        .filter((c) => /cervez/i.test(c.nombre || ''))
        .map((c) => c.id)
    );
    return activeEffectiveProducts
      .filter((p) => !isPackProduct(p))
      .filter((p) => {
        if (!q) return true;
        return (
          (p.nombre || '').toLowerCase().includes(q) ||
          (p.sku || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const aBeer =
          beerCatIds.has(a.categoria_id) || /cervez|polar|zulia|solera|regional|light|pilsen|lata|rt\b/i.test(a.nombre || '')
            ? 1
            : 0;
        const bBeer =
          beerCatIds.has(b.categoria_id) || /cervez|polar|zulia|solera|regional|light|pilsen|lata|rt\b/i.test(b.nombre || '')
            ? 1
            : 0;
        if (bBeer !== aBeer) return bBeer - aBeer;
        return Number(b.stock || 0) - Number(a.stock || 0);
      });
  }, [activeEffectiveProducts, categories, packBaseSearch]);

  const selectedPackBaseSku = packModal?.base_sku || '';
  const selectedPackBaseProduct = useMemo(() => {
    if (!selectedPackBaseSku) return null;
    return (
      activeEffectiveProducts.find(
        (p) => !isPackProduct(p) && String(p.sku || '') === String(selectedPackBaseSku)
      ) || null
    );
  }, [activeEffectiveProducts, selectedPackBaseSku]);

  const filteredProducts = useMemo(
    () =>
      activeEffectiveProducts.filter((p) => {
        if (onlyPacksFilter && !isPackProduct(p)) return false;
        const q = search.toLowerCase();
        const mSearch =
          p.nombre.toLowerCase().includes(q) || (p.sku || '').toLowerCase().includes(q);
        const mCat = selectedCat === 'Todas' || p.categoria_id === selectedCat;
        return mSearch && mCat;
      }),
    [activeEffectiveProducts, search, selectedCat, onlyPacksFilter]
  );

  const filteredOrders = useMemo(
    () =>
      orders.filter((o) => orderStatusFilter === 'todos' || o.estado === orderStatusFilter),
    [orders, orderStatusFilter]
  );

  const detailsByOrderId = useMemo(() => {
    const map = new Map();
    orderDetails.forEach((d) => {
      if (!map.has(d.pedido_id)) map.set(d.pedido_id, []);
      map.get(d.pedido_id).push(d);
    });
    return map;
  }, [orderDetails]);

  return (
    <div className="flex min-h-screen bg-[#f8f6f1] text-[#141413] relative">
      {/* Sidebar */}
      <aside
        className={`w-64 fixed inset-y-0 left-0 bg-white border-r border-[#e2ddd2] p-6 flex flex-col z-40 transition-transform duration-200 ${
          isSidebarOpen ? 'translate-x-0' : '-translate-x-full'
        } md:translate-x-0`}
      >
        <div className="pb-6 mb-6 border-b border-[#efece4] flex items-center justify-between">
          <div>
            <img src="/logo.png" alt="B.B.T." className="h-8 w-auto object-contain" />
            <p className="text-[11px] font-semibold text-[#5c5850] mt-2">Panel Operativo</p>
          </div>
          <button
            type="button"
            onClick={() => setIsSidebarOpen(false)}
            className="md:hidden p-1.5 text-[#5c5850]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="space-y-1 flex-1">
          {[
            { id: 'pedidos', label: 'Pedidos', icon: ClipboardList },
            { id: 'inventario', label: 'Inventario y Fina', icon: Package },
            { id: 'banners', label: 'Banners Home', icon: ImageIcon },
            { id: 'config', label: 'Configuración y Pagos', icon: Settings },
          ].map((tab) => {
            const TabIcon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id);
                  setIsSidebarOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-xs font-semibold rounded-sm transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#141413] text-white'
                    : 'text-[#5c5850] hover:text-[#141413] hover:bg-[#f8f6f1]'
                }`}
              >
                <TabIcon className="w-4 h-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="pt-4 border-t border-[#efece4] space-y-2">
          <button
            type="button"
            onClick={onBack}
            className="w-full py-2.5 px-3 bg-[#f8f6f1] border border-[#e2ddd2] text-xs font-semibold rounded-sm flex items-center justify-center gap-2 hover:border-[#141413] cursor-pointer"
          >
            <Store className="w-4 h-4" /> Ver Tienda
          </button>
          <button
            type="button"
            onClick={() => supabase.auth.signOut()}
            className="w-full py-2.5 px-3 bg-red-50 text-red-700 border border-red-200 text-xs font-semibold rounded-sm flex items-center justify-center gap-2 hover:bg-red-100 cursor-pointer"
          >
            <LogOut className="w-4 h-4" /> Cerrar Sesión
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 md:ml-64 p-4 md:p-10 max-w-6xl w-full">
        <div className="flex items-center justify-between gap-4 mb-6 md:hidden">
          <button
            type="button"
            onClick={() => setIsSidebarOpen(true)}
            className="p-2 bg-white border border-[#e2ddd2] rounded-sm"
          >
            <Menu className="w-5 h-5" />
          </button>
          <span className="font-display font-semibold text-lg">Panel B.B.T.</span>
          <button
            type="button"
            onClick={onBack}
            className="text-xs font-semibold underline"
          >
            Tienda
          </button>
        </div>

        {statusNotice && (
          <div className="mb-6 p-3.5 bg-[#141413] text-[#f8f6f1] text-xs font-medium rounded-sm flex items-center justify-between">
            <span>{statusNotice}</span>
            <button type="button" onClick={() => setStatusNotice('')} className="text-[#e7b98a] cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* TAB 1: ORDERS */}
        {activeTab === 'pedidos' && (
          <section className="space-y-6">
            <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#e2ddd2]">
              <div>
                <h1 className="font-display text-3xl font-semibold">Control de Pedidos</h1>
                <p className="text-xs text-[#5c5850] mt-1">
                  El inventario se descuenta al facturar en Fina POS. Gestiona aquí el estado de entrega.
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[{ value: 'todos', label: 'Todos' }, ...ORDER_STATUSES].map((st) => (
                  <button
                    key={st.value}
                    type="button"
                    onClick={() => setOrderStatusFilter(st.value)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-sm border cursor-pointer ${
                      orderStatusFilter === st.value
                        ? 'bg-[#141413] text-white border-[#141413]'
                        : 'bg-white text-[#5c5850] border-[#e2ddd2] hover:border-[#141413]'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            </header>

            {loading ? (
              <div className="p-12 text-center text-xs text-[#5c5850]">Cargando pedidos...</div>
            ) : filteredOrders.length === 0 ? (
              <div className="bg-white border border-[#e2ddd2] rounded-sm p-12 text-center text-sm text-[#5c5850]">
                No hay pedidos en este estado.
              </div>
            ) : (
              <div className="space-y-4">
                {filteredOrders.map((order) => {
                  const items = detailsByOrderId.get(order.id) || [];
                  const statusMeta =
                    ORDER_STATUSES.find((s) => s.value === order.estado) || ORDER_STATUSES[0];

                  return (
                    <div
                      key={order.id}
                      className="bg-white border border-[#e2ddd2] rounded-sm p-5 space-y-4"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#efece4]">
                        <div>
                          <div className="flex items-center gap-2.5">
                            <span className="font-mono-num text-base font-bold">
                              Orden #{order.numero_orden}
                            </span>
                            <span className={`px-2 py-0.5 text-[11px] font-semibold border rounded-sm ${statusMeta.cls}`}>
                              {statusMeta.label}
                            </span>
                          </div>
                          <p className="text-xs text-[#5c5850] mt-1">
                            {order.cliente_nombre} · {order.cliente_telefono} ·{' '}
                            {order.metodo_entrega === 'delivery' ? 'Delivery' : 'Retiro en tienda'} ·{' '}
                            {order.metodo_pago_elegido || 'Pago por definir'}
                          </p>
                        </div>

                        <div className="flex items-center gap-3">
                          <div className="text-right">
                            <p className="font-mono-num text-base font-bold">
                              ${formatPrice(order.total_usd)}
                            </p>
                            <p className="font-mono-num text-[11px] text-[#5c5850]">
                              Bs. {formatPrice(order.total_bs ?? order.total_usd * order.tasa_bcv_momento)}
                            </p>
                          </div>

                          <select
                            value={order.estado}
                            onChange={(e) => handleOrderStatusChange(order.id, e.target.value)}
                            className="px-2.5 py-2 text-xs font-semibold bg-[#f8f6f1] border border-[#e2ddd2] rounded-sm outline-none focus:border-[#141413] cursor-pointer"
                          >
                            {ORDER_STATUSES.map((s) => (
                              <option key={s.value} value={s.value}>
                                {s.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {order.metodo_entrega === 'delivery' && (
                        <div className="text-xs text-[#5c5850] flex flex-wrap items-center gap-x-4 gap-y-1">
                          <span>
                            <strong className="text-[#141413]">Dirección:</strong> {order.direccion_exacta}
                          </span>
                          {order.referencia_entrega && (
                            <span>
                              <strong className="text-[#141413]">Ref:</strong> {order.referencia_entrega}
                            </span>
                          )}
                          {order.latitud && order.longitud && (
                            <a
                              href={`https://www.google.com/maps?q=${order.latitud},${order.longitud}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-semibold text-[#9a4d1c] hover:underline"
                            >
                              Ver mapa ({order.distancia_km ?? '?'} km) <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                      )}

                      {items.length > 0 && (
                        <div className="bg-[#f8f6f1] border border-[#efece4] rounded-sm p-3 text-xs space-y-1">
                          {items.map((it) => (
                            <div key={it.id} className="flex justify-between font-mono-num">
                              <span className="font-sans">
                                <strong>{it.cantidad}x</strong> {it.nombre_producto || it.producto_id}
                              </span>
                              <span>${formatPrice(it.precio_unitario_usd * it.cantidad)}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* TAB 2: INVENTORY & FINA */}
        {activeTab === 'inventario' && (
          <section className="space-y-6">
            <header className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-[#e2ddd2]">
              <div>
                <h1 className="font-display text-3xl font-semibold">Inventario y Fina POS</h1>
                <p className="text-xs text-[#5c5850] mt-1">
                  Tenant <span className="font-mono-num">{finaStatus.tenantId}</span> · Auto-sync cada{' '}
                  {finaStatus.autoSyncIntervalSec || 60}s
                  {finaStatus.lastSyncAt
                    ? ` · Última sync: ${new Date(finaStatus.lastSyncAt).toLocaleTimeString('es-VE')}${
                        finaStatus.lastSyncCount != null ? ` (${finaStatus.lastSyncCount} prod)` : ''
                      }`
                    : ''}
                  {finaStatus.missingVars?.length > 0
                    ? ` · Faltan variables en servidor: ${finaStatus.missingVars.join(', ')}`
                    : ''}
                  {finaStatus.lastSyncError ? ` · Error: ${finaStatus.lastSyncError}` : ''}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <input
                  value={finaEndpoint}
                  onChange={(e) => setFinaEndpoint(e.target.value)}
                  placeholder="Endpoint Fina (ej. /api/pos/...)"
                  className="px-3 py-2 text-xs font-mono-num bg-white border border-[#e2ddd2] rounded-sm outline-none focus:border-[#141413] w-52"
                />
                <button
                  type="button"
                  onClick={handleFinaSync}
                  disabled={syncingFina}
                  className="px-4 py-2.5 bg-[#9a4d1c] text-white text-xs font-semibold rounded-sm hover:bg-[#141413] transition-colors inline-flex items-center gap-2 disabled:opacity-60 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncingFina ? 'animate-spin' : ''}`} />
                  {syncingFina ? 'Sincronizando...' : 'Sincronizar Fina POS'}
                </button>
                <button
                  type="button"
                  onClick={openCreatePackModal}
                  className="px-4 py-2.5 bg-[#1e3a2f] text-white text-xs font-semibold rounded-sm hover:bg-[#141413] transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Layers className="w-4 h-4" /> Cajas y Six Packs
                </button>
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(true)}
                  className="px-4 py-2.5 bg-[#141413] text-white text-xs font-semibold rounded-sm hover:bg-[#9a4d1c] transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" /> Nuevo Producto
                </button>
              </div>
            </header>

            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[#5c5850] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar por nombre o SKU..."
                  className="w-full pl-9 pr-4 py-2.5 text-sm bg-white border border-[#e2ddd2] rounded-sm outline-none focus:border-[#141413]"
                />
              </div>
              <button
                type="button"
                onClick={() => setOnlyPacksFilter((prev) => !prev)}
                className={`px-3.5 py-2.5 text-xs font-semibold rounded-sm border inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                  onlyPacksFilter
                    ? 'bg-[#1e3a2f] text-white border-[#1e3a2f]'
                    : 'bg-white text-[#141413] border-[#e2ddd2] hover:border-[#141413]'
                }`}
              >
                <Layers className="w-3.5 h-3.5" /> Solo Packs ({packCount})
              </button>
              <select
                value={selectedCat}
                onChange={(e) => setSelectedCat(e.target.value)}
                className="px-3.5 py-2.5 text-xs font-semibold bg-white border border-[#e2ddd2] rounded-sm outline-none focus:border-[#141413]"
              >
                <option value="Todas">Todas las categorías</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                  </option>
                ))}
              </select>
            </div>

            <div className="bg-white border border-[#e2ddd2] rounded-sm divide-y divide-[#efece4]">
              {filteredProducts.map((p) => {
                const editedPrice = tempPrices[p.sku];
                const isModified =
                  editedPrice !== undefined && editedPrice !== Number(p.precio_usd).toFixed(2);
                const imgFrame = parseImageFraming(p.imagen_url);
                const zoomPct = Math.round(imgFrame.zoom * 100);
                const packMeta = parsePackMeta(p.descripcion);
                const baseForPack = packMeta
                  ? findBaseProductForPack(packMeta, activeEffectiveProducts)
                  : null;

                return (
                  <div
                    key={p.sku}
                    className="p-4 md:p-5 flex flex-col md:flex-row md:items-center gap-4 justify-between"
                  >
                    <div className="flex items-center gap-4 min-w-0">
                      <div className="relative w-16 h-20 bg-[#f8f6f1] border border-[#e2ddd2] rounded-sm p-1 flex items-center justify-center shrink-0 overflow-hidden">
                        {p.imagen_url ? (
                          <button
                            type="button"
                            onClick={() => openPhotoEditor(p)}
                            title="Ajustar tamaño / zoom de la foto"
                            className="w-full h-full flex items-center justify-center cursor-pointer"
                          >
                            <FramedProductImage
                              url={p.imagen_url}
                              alt={p.nombre}
                              imgClassName="max-h-full max-w-full object-contain mix-blend-multiply"
                            />
                          </button>
                        ) : (
                          <ImageIcon className="w-5 h-5 text-[#5c5850]" />
                        )}
                        <label
                          title="Cambiar foto"
                          className="absolute bottom-0 right-0 p-1 bg-white/90 border-t border-l border-[#e2ddd2] cursor-pointer hover:bg-[#141413] hover:text-white z-10"
                        >
                          <Camera className="w-3 h-3" />
                          <input
                            type="file"
                            className="hidden"
                            accept="image/*"
                            onChange={(e) => handleProductUpload(e, p.sku)}
                          />
                        </label>
                        {uploadingSku === p.sku && (
                          <div className="absolute inset-0 bg-white/80 flex items-center justify-center z-20">
                            <RefreshCw className="w-4 h-4 animate-spin" />
                          </div>
                        )}
                      </div>

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono-num text-[#5c5850]">
                          <span>{p.sku}</span>
                          <span aria-hidden="true">·</span>
                          <span>Stock: {p.stock}</span>
                          {packMeta && (
                            <span className="px-1.5 py-0.5 text-[10px] font-sans font-semibold bg-[#1e3a2f]/10 text-[#1e3a2f] border border-[#1e3a2f]/30 rounded-sm">
                              PACK · {packMeta.units} UNDS
                            </span>
                          )}
                        </div>
                        <h3 className="font-display text-base font-semibold truncate">{p.nombre}</h3>
                        {packMeta && (
                          <p className="text-[11px] text-[#5c5850] truncate mt-0.5">
                            Auto desde:{' '}
                            <span className="font-medium text-[#141413]">
                              {baseForPack?.nombre || packMeta.base_name}
                            </span>{' '}
                            {baseForPack
                              ? `(${baseForPack.stock} unds ÷ ${packMeta.units} = ${p.stock} disp.)`
                              : '(producto base sin stock en Fina)'}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                      {packMeta && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditPackModal(p)}
                            title="Editar configuración del pack"
                            className="px-2.5 py-1.5 text-[11px] font-semibold rounded-sm border bg-[#f8f6f1] border-[#e2ddd2] text-[#141413] hover:border-[#141413] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" /> Editar pack
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeletePack(p)}
                            title="Eliminar pack"
                            className="p-1.5 text-red-700 bg-red-50 border border-red-200 hover:bg-red-700 hover:text-white rounded-sm cursor-pointer transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}

                      {p.imagen_url && (
                        <button
                          type="button"
                          onClick={() => openPhotoEditor(p)}
                          title="Ajustar tamaño y encuadre de la foto"
                          className={`px-2.5 py-1.5 text-[11px] font-semibold rounded-sm border inline-flex items-center gap-1 cursor-pointer transition-colors ${
                            imgFrame.isCustom
                              ? 'bg-[#1e3a2f]/10 border-[#1e3a2f] text-[#1e3a2f]'
                              : 'bg-[#f8f6f1] border-[#e2ddd2] text-[#5c5850] hover:border-[#141413] hover:text-[#141413]'
                          }`}
                        >
                          <ZoomIn className="w-3 h-3" /> Zoom {zoomPct}%
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => toggleProductField(p.sku, 'destacado', p.destacado)}
                        className={`px-2.5 py-1.5 text-[11px] font-semibold rounded-sm border inline-flex items-center gap-1 cursor-pointer ${
                          p.destacado
                            ? 'bg-[#9a4d1c]/10 border-[#9a4d1c] text-[#9a4d1c]'
                            : 'bg-[#f8f6f1] border-[#e2ddd2] text-[#5c5850]'
                        }`}
                      >
                        <Star className="w-3 h-3" /> {p.destacado ? 'Destacado' : 'Normal'}
                      </button>

                      {packMeta ? (
                        <span className="px-2.5 py-1.5 text-[11px] font-semibold rounded-sm border bg-[#141413] text-white border-[#141413]">
                          Precio Admin
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => toggleProductField(p.sku, 'precio_bloqueado', p.precio_bloqueado)}
                          className={`px-2.5 py-1.5 text-[11px] font-semibold rounded-sm border cursor-pointer ${
                            p.precio_bloqueado
                              ? 'bg-[#141413] text-white border-[#141413]'
                              : 'bg-[#f8f6f1] text-[#5c5850] border-[#e2ddd2]'
                          }`}
                        >
                          {p.precio_bloqueado ? 'Precio Manual' : 'Auto Fina'}
                        </button>
                      )}

                      <div className="flex items-center gap-1.5">
                        <span className="text-xs text-[#5c5850]">$</span>
                        <input
                          type="number"
                          step="0.01"
                          value={editedPrice ?? Number(p.precio_usd).toFixed(2)}
                          onChange={(e) =>
                            setTempPrices((prev) => ({ ...prev, [p.sku]: e.target.value }))
                          }
                          className="w-24 px-2.5 py-1.5 text-right font-mono-num text-sm font-semibold bg-[#f8f6f1] border border-[#e2ddd2] rounded-sm outline-none focus:border-[#141413]"
                        />
                        {isModified && (
                          <button
                            type="button"
                            onClick={() => handleConfirmPrice(p.sku)}
                            className="p-2 bg-[#1e3a2f] text-white rounded-sm cursor-pointer"
                            title="Guardar precio"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* TAB 3: BANNERS */}
        {activeTab === 'banners' && (
          <section className="space-y-6">
            <header className="flex items-end justify-between pb-5 border-b border-[#e2ddd2]">
              <div>
                <h1 className="font-display text-3xl font-semibold">Banners Promocionales</h1>
                <p className="text-xs text-[#5c5850] mt-1">
                  Administra los banners principales y campañas del Home sin tocar código.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsBannerModalOpen(true)}
                className="px-4 py-2.5 bg-[#141413] text-white text-xs font-semibold rounded-sm hover:bg-[#9a4d1c] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Nuevo Banner
              </button>
            </header>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {banners.map((b) => (
                <div
                  key={b.id}
                  className="bg-white border border-[#e2ddd2] rounded-sm overflow-hidden flex flex-col"
                >
                  <div className="h-40 bg-[#141413] relative">
                    {b.imagen_url && (
                      <img src={b.imagen_url} alt={b.titulo} className="w-full h-full object-cover" />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-transparent" />
                    <div className="absolute bottom-3 left-4 right-4 text-white">
                      {b.etiqueta && (
                        <span className="text-[10px] uppercase tracking-wider text-[#e7b98a]">
                          {b.etiqueta}
                        </span>
                      )}
                      <h3 className="font-display text-lg font-semibold leading-tight">{b.titulo}</h3>
                    </div>
                  </div>
                  <div className="p-4 flex items-center justify-between gap-3">
                    <div className="text-xs text-[#5c5850] truncate">
                      Orden {b.orden} · Enlace: {b.enlace_tipo}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => toggleBannerActive(b.id, b.activo)}
                        className={`px-2.5 py-1 text-xs font-semibold rounded-sm border cursor-pointer ${
                          b.activo
                            ? 'bg-[#1e3a2f] text-white border-[#1e3a2f]'
                            : 'bg-[#f8f6f1] text-[#5c5850] border-[#e2ddd2]'
                        }`}
                      >
                        {b.activo ? 'Activo' : 'Oculto'}
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteBanner(b.id)}
                        className="p-1.5 text-[#5c5850] hover:text-red-700 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* TAB 4: CONFIG & PAYMENT METHODS */}
        {activeTab === 'config' && (
          <section className="space-y-8">
            <header className="pb-5 border-b border-[#e2ddd2]">
              <h1 className="font-display text-3xl font-semibold">Configuración y Métodos de Pago</h1>
              <p className="text-xs text-[#5c5850] mt-1">
                Controla el número de WhatsApp receptor, tasa BCV de respaldo y métodos habilitados en el checkout.
              </p>
            </header>

            <div className="bg-white border border-[#e2ddd2] rounded-sm p-6 space-y-4">
              <h2 className="font-display text-xl font-semibold">Parámetros Generales</h2>
              {['whatsapp_pedidos', 'tasa_bcv', 'horario_tienda', ...configRows.map((c) => c.clave)]
                .filter((v, idx, arr) => arr.indexOf(v) === idx)
                .map((clave) => (
                  <div key={clave} className="flex flex-col sm:flex-row sm:items-center gap-2">
                    <label className="w-48 text-xs font-mono-num font-semibold text-[#5c5850]">
                      {clave}
                    </label>
                    <input
                      value={configEdits[clave] ?? ''}
                      onChange={(e) =>
                        setConfigEdits((prev) => ({ ...prev, [clave]: e.target.value }))
                      }
                      className="flex-1 px-3 py-2 text-sm bg-[#f8f6f1] border border-[#e2ddd2] rounded-sm outline-none focus:border-[#141413]"
                    />
                    <button
                      type="button"
                      onClick={() => handleSaveConfig(clave)}
                      className="px-4 py-2 bg-[#141413] text-white text-xs font-semibold rounded-sm hover:bg-[#9a4d1c] cursor-pointer"
                    >
                      Guardar
                    </button>
                  </div>
                ))}
            </div>

            <div className="bg-white border border-[#e2ddd2] rounded-sm p-6 space-y-4">
              <h2 className="font-display text-xl font-semibold">Métodos de Pago en Checkout</h2>
              <div className="divide-y divide-[#efece4]">
                {paymentMethods.map((pm) => (
                  <div key={pm.metodo} className="py-3 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-semibold">{pm.metodo}</p>
                      <p className="text-xs text-[#5c5850]">{pm.datos_transferencia}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => togglePaymentMethod(pm.metodo, pm.activo)}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-sm border cursor-pointer ${
                        pm.activo
                          ? 'bg-[#1e3a2f] text-white border-[#1e3a2f]'
                          : 'bg-[#f8f6f1] text-[#5c5850] border-[#e2ddd2]'
                      }`}
                    >
                      {pm.activo ? 'Activo' : 'Desactivado'}
                    </button>
                  </div>
                ))}
              </div>

              <form onSubmit={handleAddPaymentMethod} className="flex gap-2 pt-3 border-t border-[#efece4]">
                <input
                  value={newPaymentName}
                  onChange={(e) => setNewPaymentName(e.target.value)}
                  placeholder="Agregar método (ej. PayPal)"
                  className="flex-1 px-3 py-2 text-sm bg-[#f8f6f1] border border-[#e2ddd2] rounded-sm outline-none focus:border-[#141413]"
                />
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#141413] text-white text-xs font-semibold rounded-sm hover:bg-[#9a4d1c] cursor-pointer"
                >
                  Agregar
                </button>
              </form>
            </div>
          </section>
        )}
      </main>

      {/* Modal: Create Product */}
      {isCreateOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/50" onClick={() => setIsCreateOpen(false)} />
          <form
            onSubmit={handleCreateProduct}
            className="relative bg-white border border-[#e2ddd2] rounded-sm w-full max-w-lg p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto"
          >
            <div className="flex justify-between items-center border-b border-[#efece4] pb-3">
              <h2 className="font-display text-2xl font-semibold">Nuevo Producto</h2>
              <button type="button" onClick={() => setIsCreateOpen(false)} className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex flex-col items-center gap-3">
              <label className="w-28 aspect-[3/4] bg-[#f8f6f1] border border-dashed border-[#e2ddd2] p-2 flex flex-col items-center justify-center cursor-pointer rounded-sm overflow-hidden">
                {newProd.imagen_url ? (
                  <FramedProductImage
                    url={newProd.imagen_url}
                    alt=""
                    zoomOverride={newProd.imagen_zoom}
                    offsetYOverride={newProd.imagen_offset_y}
                    imgClassName="max-h-full max-w-full object-contain mix-blend-multiply"
                  />
                ) : (
                  <>
                    <Camera className="w-5 h-5 text-[#5c5850] mb-1" />
                    <span className="text-[11px] text-[#5c5850]">Subir foto</span>
                  </>
                )}
                <input
                  type="file"
                  className="hidden"
                  accept="image/*"
                  onChange={(e) => handleProductUpload(e, newProd.sku || 'nuevo', true)}
                />
              </label>

              {newProd.imagen_url && (
                <div className="w-full max-w-xs space-y-1.5 bg-[#f8f6f1] border border-[#e2ddd2] rounded-sm p-3">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[#5c5850]">
                    <span>Zoom de foto</span>
                    <span className="font-mono-num text-[#141413]">
                      {Math.round(newProd.imagen_zoom * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={Math.round(MIN_IMAGE_ZOOM * 100)}
                    max={Math.round(MAX_IMAGE_ZOOM * 100)}
                    step={5}
                    value={Math.round(newProd.imagen_zoom * 100)}
                    onChange={(e) =>
                      setNewProd((prev) => ({
                        ...prev,
                        imagen_zoom: Number(e.target.value) / 100,
                      }))
                    }
                    className="w-full accent-[#9a4d1c] cursor-pointer"
                  />
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <label className="block text-xs font-semibold mb-1">Nombre *</label>
                <input
                  required
                  value={newProd.nombre}
                  onChange={(e) => setNewProd({ ...newProd, nombre: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-[#f8f6f1] border border-[#e2ddd2] rounded-sm"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-xs font-semibold mb-1">Descripción</label>
                <input
                  value={newProd.descripcion}
                  onChange={(e) => setNewProd({ ...newProd, descripcion: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-[#f8f6f1] border border-[#e2ddd2] rounded-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">SKU *</label>
                <input
                  required
                  value={newProd.sku}
                  onChange={(e) => setNewProd({ ...newProd, sku: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-[#f8f6f1] border border-[#e2ddd2] rounded-sm font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Categoría *</label>
                <select
                  required
                  value={newProd.categoria_id}
                  onChange={(e) => setNewProd({ ...newProd, categoria_id: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-[#f8f6f1] border border-[#e2ddd2] rounded-sm"
                >
                  <option value="">Elegir...</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Precio USD *</label>
                <input
                  required
                  type="number"
                  step="0.01"
                  value={newProd.precio_usd}
                  onChange={(e) => setNewProd({ ...newProd, precio_usd: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-[#f8f6f1] border border-[#e2ddd2] rounded-sm font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Stock *</label>
                <input
                  required
                  type="number"
                  value={newProd.stock}
                  onChange={(e) => setNewProd({ ...newProd, stock: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-[#f8f6f1] border border-[#e2ddd2] rounded-sm font-mono-num"
                />
              </div>
            </div>

            <div className="flex gap-3 pt-2">
              <button
                type="submit"
                disabled={isSavingProd}
                className="flex-1 py-3 bg-[#141413] text-white text-xs font-semibold rounded-sm hover:bg-[#9a4d1c] cursor-pointer"
              >
                {isSavingProd ? 'Guardando...' : 'Registrar Producto'}
              </button>
              <button
                type="button"
                onClick={() => setIsCreateOpen(false)}
                className="px-5 py-3 border border-[#e2ddd2] text-xs font-semibold rounded-sm cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Create Banner */}
      {isBannerModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/50" onClick={() => setIsBannerModalOpen(false)} />
          <form
            onSubmit={handleCreateBanner}
            className="relative bg-white border border-[#e2ddd2] rounded-sm w-full max-w-lg p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto"
          >
            <div className="flex justify-between items-center border-b border-[#efece4] pb-3">
              <h2 className="font-display text-2xl font-semibold">Nuevo Banner</h2>
              <button type="button" onClick={() => setIsBannerModalOpen(false)} className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Imagen de banner</label>
                <label className="flex items-center justify-center gap-2 p-4 border border-dashed border-[#e2ddd2] bg-[#f8f6f1] rounded-sm cursor-pointer text-xs font-semibold text-[#5c5850]">
                  <Camera className="w-4 h-4" />
                  {newBanner.imagen_url ? 'Imagen lista (clic para cambiar)' : 'Subir foto promocional'}
                  <input type="file" className="hidden" accept="image/*" onChange={handleBannerUpload} />
                </label>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Título *</label>
                <input
                  required
                  value={newBanner.titulo}
                  onChange={(e) => setNewBanner({ ...newBanner, titulo: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-[#f8f6f1] border border-[#e2ddd2] rounded-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Subtítulo</label>
                <input
                  value={newBanner.subtitulo}
                  onChange={(e) => setNewBanner({ ...newBanner, subtitulo: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-[#f8f6f1] border border-[#e2ddd2] rounded-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Etiqueta superior</label>
                  <input
                    value={newBanner.etiqueta}
                    onChange={(e) => setNewBanner({ ...newBanner, etiqueta: e.target.value })}
                    placeholder="Ej. Oferta Fin de Semana"
                    className="w-full px-3 py-2 text-sm bg-[#f8f6f1] border border-[#e2ddd2] rounded-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Texto botón</label>
                  <input
                    value={newBanner.texto_cta}
                    onChange={(e) => setNewBanner({ ...newBanner, texto_cta: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-[#f8f6f1] border border-[#e2ddd2] rounded-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Tipo enlace</label>
                  <select
                    value={newBanner.enlace_tipo}
                    onChange={(e) => setNewBanner({ ...newBanner, enlace_tipo: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-[#f8f6f1] border border-[#e2ddd2] rounded-sm"
                  >
                    <option value="categoria">Filtrar Categoría</option>
                    <option value="busqueda">Buscar Palabra</option>
                    <option value="ninguno">Sin enlace</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Destino</label>
                  {newBanner.enlace_tipo === 'categoria' ? (
                    <select
                      value={newBanner.enlace_valor}
                      onChange={(e) => setNewBanner({ ...newBanner, enlace_valor: e.target.value })}
                      className="w-full px-3 py-2 text-sm bg-[#f8f6f1] border border-[#e2ddd2] rounded-sm"
                    >
                      <option value="">Elegir categoría...</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.nombre}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      value={newBanner.enlace_valor}
                      onChange={(e) => setNewBanner({ ...newBanner, enlace_valor: e.target.value })}
                      placeholder="Ej. Old Parr"
                      className="w-full px-3 py-2 text-sm bg-[#f8f6f1] border border-[#e2ddd2] rounded-sm"
                    />
                  )}
                </div>
              </div>
            </div>

            <div className="flex gap-3 pt-2">
              <button
                type="submit"
                disabled={savingBanner}
                className="flex-1 py-3 bg-[#141413] text-white text-xs font-semibold rounded-sm hover:bg-[#9a4d1c] cursor-pointer"
              >
                {savingBanner ? 'Guardando...' : 'Publicar Banner'}
              </button>
              <button
                type="button"
                onClick={() => setIsBannerModalOpen(false)}
                className="px-5 py-3 border border-[#e2ddd2] text-xs font-semibold rounded-sm cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Photo Zoom & Framing Editor */}
      {photoEditor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/50 backdrop-blur-xs"
            onClick={() => !savingPhotoFrame && setPhotoEditor(null)}
          />
          <div className="relative bg-white border border-[#e2ddd2] rounded-sm w-full max-w-2xl p-6 space-y-5 shadow-2xl max-h-[92vh] overflow-y-auto">
            <div className="flex justify-between items-start gap-4 border-b border-[#efece4] pb-3">
              <div className="min-w-0">
                <h2 className="font-display text-2xl font-semibold">Ajustar tamaño de foto</h2>
                <p className="text-xs text-[#5c5850] truncate mt-0.5">
                  {photoEditor.nombre} · <span className="font-mono-num">{photoEditor.sku}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => !savingPhotoFrame && setPhotoEditor(null)}
                aria-label="Cerrar editor de foto"
                className="p-1 text-[#5c5850] hover:text-[#141413] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
              {/* Live Storefront Card Preview */}
              <div className="md:col-span-5 flex flex-col items-center">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#5c5850] mb-2 self-start">
                  Vista previa en tienda
                </p>
                <div className="w-full max-w-[230px] bg-white border border-[#e2ddd2] rounded-sm overflow-hidden shadow-xs">
                  <div className="aspect-[3/4] bg-[#f8f6f1] p-4 relative overflow-hidden flex items-center justify-center border-b border-[#efece4]">
                    <FramedProductImage
                      url={photoEditor.imagen_url}
                      alt={photoEditor.nombre}
                      zoomOverride={photoEditor.zoom}
                      offsetYOverride={photoEditor.offsetY}
                      imgClassName="max-h-full max-w-full object-contain mix-blend-multiply"
                    />
                    {showFrameGuides && (
                      <div className="pointer-events-none absolute inset-0">
                        <div className="absolute top-[10%] inset-x-3 border-t border-dashed border-[#9a4d1c]/60" />
                        <div className="absolute bottom-[10%] inset-x-3 border-b border-dashed border-[#9a4d1c]/60" />
                        <div className="absolute inset-y-4 left-1/2 border-l border-dashed border-[#9a4d1c]/25" />
                        <span className="absolute top-1.5 right-2 text-[9px] font-mono-num uppercase text-[#9a4d1c]/80 bg-[#f8f6f1]/85 px-1">
                          Altura estándar
                        </span>
                      </div>
                    )}
                  </div>
                  <div className="p-3 space-y-1.5 uppercase">
                    <p className="font-display text-xs font-semibold leading-snug line-clamp-2">
                      {photoEditor.nombre}
                    </p>
                    <p className="font-mono-num text-sm font-bold text-[#141413]">
                      ${formatPrice(photoEditor.precio_usd)}
                    </p>
                  </div>
                </div>
              </div>

              {/* Zoom & Vertical Alignment Controls */}
              <div className="md:col-span-7 space-y-5">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold">Zoom / Tamaño de botella</label>
                    <span className="font-mono-num text-sm font-bold text-[#9a4d1c]">
                      {Math.round(photoEditor.zoom * 100)}%
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setPhotoEditor((prev) => ({
                          ...prev,
                          zoom: Math.max(MIN_IMAGE_ZOOM, Math.round((prev.zoom - 0.05) * 100) / 100),
                        }))
                      }
                      aria-label="Reducir zoom"
                      className="p-2 bg-[#f8f6f1] border border-[#e2ddd2] rounded-sm hover:border-[#141413] cursor-pointer"
                    >
                      <ZoomOut className="w-4 h-4" />
                    </button>
                    <input
                      type="range"
                      min={Math.round(MIN_IMAGE_ZOOM * 100)}
                      max={Math.round(MAX_IMAGE_ZOOM * 100)}
                      step={1}
                      value={Math.round(photoEditor.zoom * 100)}
                      onChange={(e) =>
                        setPhotoEditor((prev) => ({
                          ...prev,
                          zoom: Number(e.target.value) / 100,
                        }))
                      }
                      className="flex-1 accent-[#9a4d1c] cursor-pointer"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setPhotoEditor((prev) => ({
                          ...prev,
                          zoom: Math.min(MAX_IMAGE_ZOOM, Math.round((prev.zoom + 0.05) * 100) / 100),
                        }))
                      }
                      aria-label="Aumentar zoom"
                      className="p-2 bg-[#f8f6f1] border border-[#e2ddd2] rounded-sm hover:border-[#141413] cursor-pointer"
                    >
                      <ZoomIn className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {[0.75, 0.9, 1, 1.15, 1.3, 1.5, 1.75].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setPhotoEditor((prev) => ({ ...prev, zoom: preset }))}
                        className={`px-2.5 py-1 text-[11px] font-mono-num font-semibold rounded-sm border cursor-pointer transition-colors ${
                          Math.abs(photoEditor.zoom - preset) < 0.01
                            ? 'bg-[#141413] text-white border-[#141413]'
                            : 'bg-[#f8f6f1] text-[#5c5850] border-[#e2ddd2] hover:border-[#141413]'
                        }`}
                      >
                        {Math.round(preset * 100)}%
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2 pt-3 border-t border-[#efece4]">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold">Posición vertical (arriba / abajo)</label>
                    <span className="font-mono-num text-xs text-[#5c5850]">
                      {photoEditor.offsetY > 0 ? `+${photoEditor.offsetY}%` : `${photoEditor.offsetY}%`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={MIN_IMAGE_OFFSET_Y}
                    max={MAX_IMAGE_OFFSET_Y}
                    step={1}
                    value={photoEditor.offsetY}
                    onChange={(e) =>
                      setPhotoEditor((prev) => ({
                        ...prev,
                        offsetY: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-[#141413] cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] text-[#5c5850]">
                    <span>Más arriba</span>
                    <span>Centrado</span>
                    <span>Más abajo</span>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-[#efece4] gap-3">
                  <label className="inline-flex items-center gap-2 text-xs text-[#5c5850] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={showFrameGuides}
                      onChange={(e) => setShowFrameGuides(e.target.checked)}
                      className="accent-[#9a4d1c] cursor-pointer"
                    />
                    Mostrar guías de altura estándar
                  </label>

                  <button
                    type="button"
                    onClick={() => setPhotoEditor((prev) => ({ ...prev, zoom: 1, offsetY: 0 }))}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#5c5850] hover:text-[#141413] cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Restablecer
                  </button>
                </div>

                <p className="text-[11px] text-[#5c5850] bg-[#f8f6f1] border border-[#e2ddd2] rounded-sm p-3 leading-relaxed">
                  Alinea la tapa con la línea punteada superior y la base con la inferior para que todas las botellas se vean del mismo tamaño en tu tienda.
                </p>

                <div className="flex gap-3 pt-1">
                  <button
                    type="button"
                    onClick={handleSavePhotoFrame}
                    disabled={savingPhotoFrame}
                    className="flex-1 py-3 bg-[#1e3a2f] text-white text-xs font-semibold rounded-sm hover:bg-[#141413] transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    {savingPhotoFrame ? 'Guardando...' : 'Guardar tamaño'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPhotoEditor(null)}
                    disabled={savingPhotoFrame}
                    className="px-5 py-3 border border-[#e2ddd2] text-xs font-semibold rounded-sm hover:border-[#141413] cursor-pointer"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Create / Edit Linked Box or Six Pack */}
      {packModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/50 backdrop-blur-xs"
            onClick={() => !savingPack && setPackModal(null)}
          />
          <form
            onSubmit={handleSavePack}
            className="relative bg-white border border-[#e2ddd2] rounded-sm w-full max-w-2xl p-6 space-y-5 shadow-2xl max-h-[92vh] overflow-y-auto"
          >
            <div className="flex justify-between items-start gap-4 border-b border-[#efece4] pb-3">
              <div>
                <h2 className="font-display text-2xl font-semibold">
                  {packModal.editingSku ? 'Editar Caja o Six Pack' : 'Crear Caja o Six Pack'}
                </h2>
                <p className="text-xs text-[#5c5850] mt-0.5">
                  El stock se calcula automáticamente desde las unidades sincronizadas de Fina (sin consumo extra).
                </p>
              </div>
              <button
                type="button"
                onClick={() => !savingPack && setPackModal(null)}
                className="p-1 text-[#5c5850] hover:text-[#141413] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Step 1: Presentation Presets */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold">1. Tipo de presentación</label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {PACK_PRESETS.map((preset) => {
                  const active = packModal.preset === preset.key;
                  return (
                    <button
                      key={preset.key}
                      type="button"
                      onClick={() =>
                        setPackModal((prev) => {
                          if (!prev) return prev;
                          const nextUnits = preset.key === 'custom' ? prev.units : preset.units;
                          return {
                            ...prev,
                            preset: preset.key,
                            units: nextUnits,
                            nombre: prev.nameManuallyEdited
                              ? prev.nombre
                              : suggestPackName(preset.key, nextUnits, prev.base_name),
                          };
                        })
                      }
                      className={`p-2.5 rounded-sm border text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#1e3a2f] text-white border-[#1e3a2f]'
                          : 'bg-[#f8f6f1] text-[#141413] border-[#e2ddd2] hover:border-[#141413]'
                      }`}
                    >
                      <p className="text-xs font-semibold leading-tight">{preset.shortLabel}</p>
                      <p className={`text-[11px] font-mono-num mt-0.5 ${active ? 'text-stone-200' : 'text-[#5c5850]'}`}>
                        {preset.key === 'custom' ? 'A medida' : `${preset.units} unds`}
                      </p>
                    </button>
                  );
                })}
              </div>

              {packModal.preset === 'custom' && (
                <div className="pt-1 flex items-center gap-3">
                  <label className="text-xs font-semibold text-[#5c5850]">Unidades por pack:</label>
                  <input
                    type="number"
                    min={2}
                    max={200}
                    required
                    value={packModal.units}
                    onChange={(e) => {
                      const val = Math.max(2, parseInt(e.target.value, 10) || 2);
                      setPackModal((prev) =>
                        prev
                          ? {
                              ...prev,
                              units: val,
                              nombre: prev.nameManuallyEdited
                                ? prev.nombre
                                : suggestPackName(prev.preset, val, prev.base_name),
                            }
                          : prev
                      );
                    }}
                    className="w-24 px-3 py-1.5 text-sm font-mono-num bg-[#f8f6f1] border border-[#e2ddd2] rounded-sm"
                  />
                </div>
              )}
            </div>

            {/* Step 2: Base Product Selector */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold">
                2. Producto individual base (sincronizado de Fina) *
              </label>
              <div className="relative">
                <Search className="w-4 h-4 text-[#5c5850] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={packBaseSearch}
                  onChange={(e) => setPackBaseSearch(e.target.value)}
                  placeholder="Buscar cerveza (ej. Polar, Zulia, Solera, Regional, Lata, RT)..."
                  className="w-full pl-9 pr-3 py-2 text-sm bg-[#f8f6f1] border border-[#e2ddd2] rounded-sm outline-none focus:border-[#141413]"
                />
              </div>

              <div className="max-h-44 overflow-y-auto border border-[#e2ddd2] rounded-sm divide-y divide-[#efece4] bg-white">
                {baseProductCandidates.slice(0, 40).map((cand) => {
                  const isSelected = String(cand.sku) === String(packModal.base_sku);
                  const previewPacks = calculatePackStock(cand.stock, packModal.units);
                  return (
                    <button
                      key={cand.sku}
                      type="button"
                      onClick={() =>
                        setPackModal((prev) =>
                          prev
                            ? {
                                ...prev,
                                base_sku: cand.sku,
                                base_name: cand.nombre,
                                categoria_id: prev.categoria_id || cand.categoria_id || '',
                                nombre: prev.nameManuallyEdited
                                  ? prev.nombre
                                  : suggestPackName(prev.preset, prev.units, cand.nombre),
                              }
                            : prev
                        )
                      }
                      className={`w-full px-3 py-2 text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                        isSelected ? 'bg-[#1e3a2f]/10' : 'hover:bg-[#f8f6f1]'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold truncate text-[#141413]">{cand.nombre}</p>
                        <p className="text-[11px] font-mono-num text-[#5c5850]">
                          Stock: {cand.stock} unds · Unitario: ${formatPrice(cand.precio_usd)}
                        </p>
                      </div>
                      <span
                        className={`text-[11px] font-mono-num font-semibold px-2 py-0.5 rounded-sm shrink-0 ${
                          previewPacks > 0
                            ? 'bg-[#1e3a2f]/15 text-[#1e3a2f]'
                            : 'bg-[#efece4] text-[#5c5850]'
                        }`}
                      >
                        {previewPacks} disp.
                      </span>
                    </button>
                  );
                })}
                {baseProductCandidates.length === 0 && (
                  <p className="p-4 text-xs text-center text-[#5c5850]">
                    No se encontraron productos base con esa búsqueda.
                  </p>
                )}
              </div>

              {selectedPackBaseProduct && (
                <div className="p-3 bg-[#f8f6f1] border border-[#e2ddd2] rounded-sm flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="text-[#5c5850]">Cálculo automático: </span>
                    <span className="font-mono-num font-bold text-[#141413]">
                      {selectedPackBaseProduct.stock} unds ÷ {packModal.units} ={' '}
                      {calculatePackStock(selectedPackBaseProduct.stock, packModal.units)} disponibles
                    </span>
                  </div>
                  <div className="text-[11px] text-[#5c5850] font-mono-num">
                    Ref. unitario × {packModal.units}: $
                    {formatPrice(Number(selectedPackBaseProduct.precio_usd || 0) * packModal.units)}
                  </div>
                </div>
              )}
            </div>

            {/* Step 3: Name, Category, Price & Optional Photo */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-start pt-1">
              <div className="sm:col-span-4 flex flex-col items-center gap-2">
                <label className="w-28 aspect-[3/4] bg-[#f8f6f1] border border-dashed border-[#e2ddd2] p-2 flex flex-col items-center justify-center cursor-pointer rounded-sm overflow-hidden relative">
                  {packModal.imagen_url ? (
                    <FramedProductImage
                      url={packModal.imagen_url}
                      alt=""
                      zoomOverride={packModal.imagen_zoom}
                      offsetYOverride={packModal.imagen_offset_y}
                      imgClassName="max-h-full max-w-full object-contain"
                    />
                  ) : (
                    <>
                      <Camera className="w-5 h-5 text-[#5c5850] mb-1" />
                      <span className="text-[11px] text-[#5c5850] text-center">Foto del pack</span>
                    </>
                  )}
                  {uploadingPackPhoto && (
                    <div className="absolute inset-0 bg-white/80 flex items-center justify-center">
                      <RefreshCw className="w-4 h-4 animate-spin" />
                    </div>
                  )}
                  <input
                    type="file"
                    className="hidden"
                    accept="image/*"
                    onChange={handlePackPhotoUpload}
                  />
                </label>
                {packModal.imagen_url && (
                  <div className="w-full space-y-1">
                    <div className="flex justify-between text-[10px] font-mono-num text-[#5c5850]">
                      <span>Zoom</span>
                      <span>{Math.round(packModal.imagen_zoom * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={Math.round(MIN_IMAGE_ZOOM * 100)}
                      max={Math.round(MAX_IMAGE_ZOOM * 100)}
                      step={5}
                      value={Math.round(packModal.imagen_zoom * 100)}
                      onChange={(e) =>
                        setPackModal((prev) =>
                          prev ? { ...prev, imagen_zoom: Number(e.target.value) / 100 } : prev
                        )
                      }
                      className="w-full accent-[#9a4d1c] cursor-pointer"
                    />
                  </div>
                )}
              </div>

              <div className="sm:col-span-8 grid grid-cols-2 gap-3">
                <div className="col-span-2">
                  <label className="block text-xs font-semibold mb-1">Nombre visible en tienda *</label>
                  <input
                    required
                    value={packModal.nombre}
                    onChange={(e) =>
                      setPackModal((prev) =>
                        prev ? { ...prev, nombre: e.target.value, nameManuallyEdited: true } : prev
                      )
                    }
                    placeholder="Ej. CAJA LATA 24 UNDS - POLAR PILSEN"
                    className="w-full px-3 py-2 text-sm bg-[#f8f6f1] border border-[#e2ddd2] rounded-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1">Precio USD (Admin) *</label>
                  <input
                    required
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={packModal.precio_usd}
                    onChange={(e) =>
                      setPackModal((prev) => (prev ? { ...prev, precio_usd: e.target.value } : prev))
                    }
                    placeholder="Ej. 24.00"
                    className="w-full px-3 py-2 text-sm font-mono-num bg-[#f8f6f1] border border-[#e2ddd2] rounded-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1">Categoría</label>
                  <select
                    value={packModal.categoria_id}
                    onChange={(e) =>
                      setPackModal((prev) =>
                        prev ? { ...prev, categoria_id: e.target.value } : prev
                      )
                    }
                    className="w-full px-3 py-2 text-sm bg-[#f8f6f1] border border-[#e2ddd2] rounded-sm"
                  >
                    <option value="">Heredar del producto base</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nombre}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="flex gap-3 pt-2 border-t border-[#efece4]">
              <button
                type="submit"
                disabled={savingPack || !packModal.base_sku}
                className="flex-1 py-3 bg-[#1e3a2f] text-white text-xs font-semibold rounded-sm hover:bg-[#141413] transition-colors disabled:opacity-50 cursor-pointer"
              >
                {savingPack
                  ? 'Guardando...'
                  : packModal.editingSku
                  ? 'Guardar cambios del pack'
                  : 'Crear Caja / Six Pack'}
              </button>
              <button
                type="button"
                onClick={() => setPackModal(null)}
                disabled={savingPack}
                className="px-5 py-3 border border-[#e2ddd2] text-xs font-semibold rounded-sm cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}