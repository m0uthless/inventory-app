from __future__ import annotations

from datetime import date, datetime, time

from decimal import Decimal

from django.db import IntegrityError, transaction
from django.db.models import Case, Count, Exists, IntegerField, Min, OuterRef, Prefetch, Q, Sum, When
from django.db.models.functions import ExtractMonth
from django.utils import timezone
from django_filters import rest_framework as filters
from django_filters.rest_framework import DjangoFilterBackend
from core.app_settings import upload_max_bytes
from portal.permissions import IsInternalOrPortalDedicatedApp, PortalModelPermissions
from rest_framework.exceptions import PermissionDenied
from rest_framework import permissions, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.filters import OrderingFilter, SearchFilter
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response

from audit.utils import log_event
from core.media import build_action_url, protected_media_response
from core.permissions import CanRestoreModelPermission
from core.mixins import RestoreActionMixin, SoftDeleteAuditMixin
from core.soft_delete import apply_soft_delete_filters
from core.uploads import validate_upload

from .models import (
    LOCKED_WHEN_NOT_INSERITO,
    PURCHASE_ORDER_STATUS_ORDER,
    PurchaseOrderAmountMode,
    PurchaseOrderDocument,
    PurchaseOrderDocumentKind,
    PurchaseOrderEntry,
    PurchaseOrderReportRequest,
    PurchaseOrderReportRequestStatus,
    PurchaseOrderStatus,
    PurchaseOrderType,
)
from . import report_requests
from .visibility import can_edit_po, visible_po_q

DOCUMENT_ALLOWED_EXTENSIONS = ["pdf"]
DOCUMENT_ALLOWED_CONTENT_TYPES = ["application/pdf"]

# Stato raggiunto -> kind del documento creato da quella transizione, e campo
# timestamp popolato. Punto 9: ogni transizione crea una nuova riga
# PurchaseOrderDocument (append), non sovrascrive più un campo singolo.
STATUS_DOCUMENT_KIND = {
    PurchaseOrderStatus.INVIATO:   PurchaseOrderDocumentKind.OFFER,
    PurchaseOrderStatus.RICEVUTO:  PurchaseOrderDocumentKind.PO,
    PurchaseOrderStatus.FATTURATO: PurchaseOrderDocumentKind.INVOICE,
}
STATUS_TIMESTAMP_FIELD = {
    PurchaseOrderStatus.INVIATO:   "sent_at",
    PurchaseOrderStatus.RICEVUTO:  "received_at",
    PurchaseOrderStatus.FATTURATO: "invoiced_at",
}


def _validate_document(value):
    return validate_upload(
        value,
        label="documento",
        max_bytes=upload_max_bytes("po"),
        allowed_extensions=DOCUMENT_ALLOWED_EXTENSIONS,
        allowed_content_types=DOCUMENT_ALLOWED_CONTENT_TYPES,
        strict_real_mime=True,
    )


# ─── PurchaseOrderDocument serializer ────────────────────────────────────────

class PurchaseOrderDocumentSerializer(serializers.ModelSerializer):
    kind_label           = serializers.CharField(source="get_kind_display", read_only=True)
    filename             = serializers.SerializerMethodField()
    url                  = serializers.SerializerMethodField()
    uploaded_by_username = serializers.CharField(source="uploaded_by.username", read_only=True, default=None)

    class Meta:
        model = PurchaseOrderDocument
        fields = [
            "id", "kind", "kind_label", "filename", "url",
            "uploaded_at", "uploaded_by", "uploaded_by_username",
        ]
        read_only_fields = fields

    def get_filename(self, obj):
        if obj.original_filename:
            return obj.original_filename
        return obj.file.name.rsplit("/", 1)[-1] if obj.file else None

    def get_url(self, obj):
        return build_action_url(
            request=self.context.get("request"),
            relative_path=f"/api/purchase-order-entries/{obj.entry_id}/documents/{obj.pk}/",
        )


# ─── Serializer ──────────────────────────────────────────────────────────────

class PurchaseOrderEntrySerializer(serializers.ModelSerializer):
    customer_name       = serializers.SerializerMethodField()
    customer_code       = serializers.CharField(source="customer.code", read_only=True, default=None)
    kind_label          = serializers.CharField(source="get_kind_display",        read_only=True)
    amount_mode_label   = serializers.CharField(source="get_amount_mode_display", read_only=True)
    status_label        = serializers.CharField(source="get_status_display",      read_only=True)
    created_by_username = serializers.CharField(source="created_by.username",   read_only=True, default=None)
    followed_by_name    = serializers.SerializerMethodField()
    area_label          = serializers.CharField(source="area.label", read_only=True, default=None)
    is_invoiced         = serializers.BooleanField(read_only=True)
    is_editable         = serializers.BooleanField(read_only=True)
    is_customer_placeholder = serializers.BooleanField(read_only=True)
    report_status       = serializers.SerializerMethodField()
    signed_report       = serializers.SerializerMethodField()
    report_request      = serializers.SerializerMethodField()
    has_trashed_report  = serializers.SerializerMethodField()

    # Punto 9: lista di documenti (0..N per tipo), non più un singolo file per
    # tipo. Sola lettura qui: l'upload passa dall'azione dedicata `documents`.
    documents = PurchaseOrderDocumentSerializer(many=True, read_only=True)

    class Meta:
        model  = PurchaseOrderEntry
        fields = [
            "id",
            "offer_date",
            "description",
            "client_name",
            "customer", "customer_name", "customer_code", "customer_placeholder", "is_customer_placeholder",
            "purchase_order",
            "invoice_number", "is_invoiced",
            "kind", "kind_label",
            "status", "status_label", "is_editable",
            "sent_at", "received_at", "invoiced_at",
            "documents",
            "amount_mode", "amount_mode_label",
            "days", "daily_rate", "amount",
            "costs_incurred",
            "notes",
            "followed_by", "followed_by_name",
            "area", "area_label",
            "report_status", "signed_report", "report_request", "has_trashed_report",
            "created_by", "created_by_username",
            "created_at", "updated_at", "deleted_at",
        ]
        read_only_fields = [
            "id",
            "customer_name", "customer_code",
            "kind_label", "amount_mode_label",
            "status", "status_label", "is_editable",
            "sent_at", "received_at", "invoiced_at",
            "is_invoiced",
            "is_customer_placeholder",
            "documents",
            "followed_by_name", "area_label",
            "report_status", "signed_report", "report_request", "has_trashed_report",
            "created_by", "created_by_username",
            "created_at", "updated_at", "deleted_at",
        ]

    def get_followed_by_name(self, obj):
        u = obj.followed_by
        if not u:
            return None
        return (f"{u.first_name} {u.last_name}".strip() or u.username)

    def _active_report(self, obj):
        cached = getattr(obj, "_active_reports", None)
        if cached is None:
            cached = list(obj.signed_reports.filter(deleted_at__isnull=True))
        return cached[0] if cached else None

    def get_has_trashed_report(self, obj):
        """True se c'è un rapportino nel Cestino e nessuno attivo (si può ripristinare)."""
        if self._active_report(obj):
            return False
        cached = getattr(obj, "_trashed_reports", None)
        if cached is None:
            return obj.signed_reports.filter(deleted_at__isnull=False).exists()
        return bool(cached)

    def _open_request(self, obj):
        cached = getattr(obj, "_open_requests", None)
        if cached is None:
            cached = list(obj.report_requests.filter(status=PurchaseOrderReportRequestStatus.OPEN).select_related("assigned_to", "requested_by"))
        return cached[0] if cached else None

    def get_report_status(self, obj):
        if self._active_report(obj):
            return "signed"
        return "requested" if self._open_request(obj) else None

    def get_signed_report(self, obj):
        rep = self._active_report(obj)
        if rep is None:
            return None
        return {
            "id": rep.id,
            "company": rep.company,
            "company_label": rep.get_company_display(),
            "number": rep.number,
            "signed_at": rep.signed_at,
            "customer_signer_name": rep.customer_signer_name,
            "pdf_url": build_action_url(
                request=self.context.get("request"),
                relative_path=f"/api/purchase-order-entries/{obj.pk}/signed-report/pdf/",
            ),
        }

    def get_report_request(self, obj):
        req = self._open_request(obj)
        if req is None:
            return None
        return {
            "id": req.id,
            "assigned_to": req.assigned_to_id,
            "assigned_to_name": report_requests.user_label(req.assigned_to) or None,
            "requested_by_name": report_requests.user_label(req.requested_by) or None,
            "requested_at": req.created_at,
        }

    def validate_followed_by(self, value):
        if value is not None and not value.is_active:
            raise serializers.ValidationError("La persona scelta non è più attiva.")
        return value

    def get_customer_name(self, obj):
        """Nome del cliente collegato: il testo libero (customer_placeholder)
        ha priorità se presente — è mutuamente esclusivo col cliente vero e
        proprio (vedi validate()). Altrimenti display_name del cliente reale
        (fallback su name), o None se non c'è nessun collegamento."""
        if obj.customer_placeholder:
            return obj.customer_placeholder
        if not obj.customer_id:
            return None
        return obj.customer.display_name or obj.customer.name

    def validate(self, attrs):
        # ── Blocco campi descrizione/importo fuori dallo stato INSERITO ───────
        # (status è read-only quindi non può essere cambiato da qui: cambia
        # solo tramite le action advance()/revert() del ViewSet.)
        if self.instance is not None and self.instance.status != PurchaseOrderStatus.INSERITO:
            locked_errors = {}
            for field in LOCKED_WHEN_NOT_INSERITO:
                if field in attrs and attrs[field] != getattr(self.instance, field):
                    locked_errors[field] = (
                        "Non modificabile con lo stato attuale. "
                        "Riporta il Purchase Order in stato 'Inserito' per modificarlo."
                    )
            if locked_errors:
                raise serializers.ValidationError(locked_errors)

        mode = attrs.get("amount_mode", getattr(self.instance, "amount_mode", PurchaseOrderAmountMode.FISSO))

        if mode == PurchaseOrderAmountMode.GIORNATE:
            days = attrs.get("days", getattr(self.instance, "days", None))
            rate = attrs.get("daily_rate", getattr(self.instance, "daily_rate", None))
            errors = {}
            if days is None:
                errors["days"] = "Le giornate sono obbligatorie in modalità 'Giornate × tariffa'."
            if rate is None:
                errors["daily_rate"] = "La tariffa/giorno è obbligatoria in modalità 'Giornate × tariffa'."
            if errors:
                raise serializers.ValidationError(errors)
        else:
            amount = attrs.get("amount", getattr(self.instance, "amount", None))
            if amount is None:
                raise serializers.ValidationError({"amount": "L'importo è obbligatorio in modalità 'Valore fisso'."})
            # In modalità fisso, giornate/tariffa non sono usate: le azzeriamo
            # per evitare valori residui inconsistenti da un cambio modalità.
            attrs.setdefault("days", None)
            attrs.setdefault("daily_rate", None)

        customer = attrs.get("customer", getattr(self.instance, "customer", None))
        client_name = attrs.get("client_name", getattr(self.instance, "client_name", None))
        if not customer and not (client_name or "").strip():
            raise serializers.ValidationError({"client_name": "Indica il committente (testo libero o cliente collegato)."})

        # Cliente collegato: `customer` (anagrafica) e `customer_placeholder`
        # (testo libero) sono mutuamente esclusivi — stesso concetto del
        # pattern in issues.models, ma senza sentinella perché qui `customer`
        # resta nullable.
        placeholder = attrs.get("customer_placeholder", getattr(self.instance, "customer_placeholder", "")) or ""
        if placeholder.strip() and customer:
            raise serializers.ValidationError({
                "customer_placeholder": "Non puoi indicare sia un cliente collegato che un testo libero: scegli uno dei due.",
            })

        return attrs


# ─── Filters ─────────────────────────────────────────────────────────────────

class PurchaseOrderEntryFilter(filters.FilterSet):
    kind             = filters.MultipleChoiceFilter(choices=PurchaseOrderType.choices)
    status           = filters.MultipleChoiceFilter(choices=PurchaseOrderStatus.choices)
    amount_mode      = filters.CharFilter(field_name="amount_mode")
    customer         = filters.NumberFilter(field_name="customer_id")
    invoiced         = filters.BooleanFilter(method="filter_invoiced")
    year             = filters.NumberFilter(field_name="offer_date", lookup_expr="year")
    offer_date_after  = filters.DateFilter(field_name="offer_date", lookup_expr="gte")
    offer_date_before = filters.DateFilter(field_name="offer_date", lookup_expr="lte")
    # Ricerca per singola colonna (riga di ricerca sotto le intestazioni).
    description_q    = filters.CharFilter(field_name="description", lookup_expr="icontains")
    client_q         = filters.CharFilter(method="filter_client_q")
    ref_q            = filters.CharFilter(method="filter_ref_q")
    month            = filters.NumberFilter(field_name="offer_date", lookup_expr="month")
    followed_by      = filters.NumberFilter(field_name="followed_by_id")
    area             = filters.CharFilter(method="filter_area")
    report           = filters.CharFilter(method="filter_report")

    class Meta:
        model  = PurchaseOrderEntry
        fields = ["kind", "status", "amount_mode", "customer", "invoiced", "year"]

    def filter_client_q(self, queryset, name, value):
        v = (value or "").strip()
        if not v:
            return queryset
        return queryset.filter(
            Q(client_name__icontains=v) | Q(customer__name__icontains=v)
            | Q(customer__display_name__icontains=v) | Q(customer_placeholder__icontains=v)
        )

    def filter_ref_q(self, queryset, name, value):
        v = (value or "").strip()
        if not v:
            return queryset
        return queryset.filter(Q(purchase_order__icontains=v) | Q(invoice_number__icontains=v))

    def filter_area(self, queryset, name, value):
        # ?area=<id> oppure ?area=none (senza area)
        v = (value or "").strip()
        if v == "none":
            return queryset.filter(area__isnull=True)
        if v.isdigit():
            return queryset.filter(area_id=int(v))
        return queryset

    def filter_report(self, queryset, name, value):
        # ?report=signed|requested|none (il firmato nel Cestino conta come assente)
        v = (value or "").strip()
        signed_ids = _active_reports_qs().filter(purchase_order__isnull=False).values("purchase_order_id")
        requested_ids = PurchaseOrderReportRequest.objects.filter(
            status=PurchaseOrderReportRequestStatus.OPEN,
        ).values("entry_id")
        if v == "signed":
            return queryset.filter(pk__in=signed_ids)
        if v == "requested":
            return queryset.filter(pk__in=requested_ids).exclude(pk__in=signed_ids)
        if v == "none":
            return queryset.exclude(pk__in=signed_ids).exclude(pk__in=requested_ids)
        return queryset

    def filter_invoiced(self, queryset, name, value):
        if value is True:
            return queryset.exclude(invoice_number="")
        if value is False:
            return queryset.filter(invoice_number="")
        return queryset


def _active_reports_qs():
    from maintenance.models import MaintenanceReport

    return MaintenanceReport.objects.filter(deleted_at__isnull=True)


def _trashed_reports_qs():
    from maintenance.models import MaintenanceReport

    return MaintenanceReport.objects.filter(deleted_at__isnull=False)


# ─── ViewSet ─────────────────────────────────────────────────────────────────

class PurchaseOrderEntryViewSet(RestoreActionMixin, SoftDeleteAuditMixin, viewsets.ModelViewSet):
    """ViewSet per PurchaseOrderEntry.

    Eredita da RestoreActionMixin + SoftDeleteAuditMixin (vedi core.mixins):
    perform_create/perform_update/perform_destroy standard con audit log,
    più l'azione `restore`/`bulk_restore`. Nessun override necessario perché
    il modello ha created_by/updated_by come tutti gli altri moduli CRUD.

    Workflow (`advance`/`revert`): SEMPRE un passo alla volta, in entrambe le
    direzioni (deciso in chat). Il PDF è opzionale in `advance` — se assente
    può essere caricato dopo (o in aggiunta) tramite POST multipart su
    `documents` (Punto 9: multi-PDF per tipo, un upload = una nuova riga, mai
    una sostituzione). Download e cancellazione del singolo PDF passano da
    `documents/{doc_id}` (GET per scaricare, DELETE per rimuovere).
    """

    # RestoreActionMixin: nessuna personalizzazione necessaria (created_by/
    # updated_by presenti come negli altri moduli CRUD standard).

    # Lettura con view_purchaseorderentry (il default lascerebbe GET/HEAD liberi a
    # chiunque abbia access_archie, es. il tecnico del rapportino) + barriera Portal/Archie.
    permission_classes = [PortalModelPermissions, IsInternalOrPortalDedicatedApp]
    serializer_class = PurchaseOrderEntrySerializer
    parser_classes   = [MultiPartParser, FormParser, JSONParser]
    filter_backends  = [DjangoFilterBackend, SearchFilter, OrderingFilter]
    filterset_class  = PurchaseOrderEntryFilter
    search_fields    = [
        "description", "client_name", "purchase_order",
        "invoice_number", "customer__name", "customer__display_name",
        "customer_placeholder",
    ]
    ordering_fields  = [
        "offer_date", "created_at", "updated_at", "amount",
        "client_name", "kind", "amount_mode", "status", "deleted_at",
        # Punto 8 (fix): mancavano queste colonne, cliccare il loro header
        # nel datagrid non ordinava (ricadeva silenziosamente sul default).
        "description", "purchase_order", "costs_incurred",
        # "is_invoiced"/"customer_name" non sono campi DB reali (property e
        # SerializerMethodField): il frontend li traduce nei campi veri
        # sottostanti prima di inviare il parametro `ordering` (vedi
        # PurchaseOrders.tsx, orderingMap passato a buildDrfListParams).
        "invoice_number", "customer__display_name",
        "followed_by__first_name",
        "report_rank",
    ]
    ordering = ["-offer_date"]

    def get_queryset(self):
        qs = PurchaseOrderEntry.objects.select_related(
            "customer", "created_by", "updated_by", "followed_by", "area",
        ).prefetch_related(
            "documents", "documents__uploaded_by",
            Prefetch("signed_reports", queryset=_active_reports_qs(), to_attr="_active_reports"),
            Prefetch("signed_reports", queryset=_trashed_reports_qs(), to_attr="_trashed_reports"),
            Prefetch(
                "report_requests",
                queryset=PurchaseOrderReportRequest.objects.filter(status=PurchaseOrderReportRequestStatus.OPEN)
                .select_related("assigned_to", "requested_by"),
                to_attr="_open_requests",
            ),
        ).filter(visible_po_q(self.request.user))
        # Colonna «Rapportino» ordinabile: nessuno 0, richiesto 1, firmato 2.
        signed = Exists(_active_reports_qs().filter(purchase_order=OuterRef("pk")))
        requested = Exists(PurchaseOrderReportRequest.objects.filter(entry=OuterRef("pk"), status=PurchaseOrderReportRequestStatus.OPEN))
        qs = qs.annotate(report_rank=Case(When(signed, then=2), When(requested, then=1), default=0, output_field=IntegerField()))
        return apply_soft_delete_filters(qs, request=self.request, action_name=getattr(self, "action", ""))

    def _check_area(self, entry):
        """I PO con un'area li modificano solo i membri di quell'area (o il superuser)."""
        if not can_edit_po(self.request.user, entry):
            raise PermissionDenied("Puoi modificare solo i PO della tua area.")

    def perform_create(self, serializer):
        # Senza `area` nel body: quella del profilo di chi crea. `area: null` = senza area.
        if "area" not in serializer.validated_data:
            serializer.validated_data["area"] = getattr(getattr(self.request.user, "profile", None), "leave_area", None)
        super().perform_create(serializer)

    def perform_update(self, serializer):
        self._check_area(serializer.instance)
        before = serializer.instance.followed_by_id
        with transaction.atomic():
            super().perform_update(serializer)
            entry = serializer.instance
            if entry.followed_by_id != before:
                report_requests.reassign_open_request(entry)

    def perform_destroy(self, instance):
        self._check_area(instance)
        with transaction.atomic():
            super().perform_destroy(instance)
            report_requests.cancel_open_request(instance)

    @action(detail=True, methods=["post"], permission_classes=[CanRestoreModelPermission, IsInternalOrPortalDedicatedApp])
    def restore(self, request, pk=None):
        self._check_area(self.get_object())
        return super().restore(request, pk=pk)

    def _get_scoped_trash_queryset(self):
        # Il ripristino multiplo tocca solo i PO modificabili da chi lo chiede.
        qs = super()._get_scoped_trash_queryset()
        user = self.request.user
        if user.is_superuser:
            return qs
        uid = getattr(getattr(user, "profile", None), "leave_area_id", None)
        return qs.filter(Q(area_id=uid) | Q(area__isnull=True)) if uid is not None else qs.filter(area__isnull=True)

    def _has_change_perm(self, request) -> bool:
        return bool(request.user and request.user.has_perm("purchaseorders.change_purchaseorderentry"))

    # ── KPI ──────────────────────────────────────────────────────────────────

    @action(detail=False, methods=["get"], url_path="summary")
    def summary(self, request):
        """Conteggi/totali per i KPI in testata pagina, filtrati per anno (`?year=`).

        `total_amount` è la somma degli importi di TUTTI i Purchase Order,
        indipendentemente dallo stato workflow (deciso in chat). `to_send` e
        `waiting` sono invece conteggi filtrati per stato:
          - to_send: stato INSERITO (offerta non ancora inviata)
          - waiting: stato INVIATO o RICEVUTO (in attesa di riscontro dal cliente)

        Include anche il confronto con l'anno precedente (`previous_year`,
        `previous_year_amount`, `yoy_delta_pct`) per il KPI di variazione
        annua del totale in Euro (deciso in chat). `yoy_delta_pct` è `None`
        quando l'anno precedente non ha importi da confrontare (evita
        divisioni per zero / percentuali fuorvianti).

        `?kind=` (opzionale, ordinario/extra) filtra i KPI per tipo di PO,
        in coerenza col filtro di tipo del datagrid — se assente/valore non
        valido i KPI restano calcolati su tutti i tipi.
        """
        base_qs = PurchaseOrderEntry.objects.filter(visible_po_q(request.user), deleted_at__isnull=True)

        kind_param = request.query_params.get("kind")
        if kind_param in PurchaseOrderType.values:
            base_qs = base_qs.filter(kind=kind_param)

        base_qs = PurchaseOrderEntryFilter({"area": request.query_params.get("area") or ""}, queryset=base_qs).qs

        year_param = request.query_params.get("year")
        try:
            year = int(year_param) if year_param else None
        except (TypeError, ValueError):
            year = None

        qs = base_qs.filter(offer_date__year=year) if year else base_qs

        total_amount = qs.aggregate(total=Sum("amount"))["total"] or Decimal("0")
        to_send = qs.filter(status=PurchaseOrderStatus.INSERITO).count()
        waiting = qs.filter(status__in=[PurchaseOrderStatus.INVIATO, PurchaseOrderStatus.RICEVUTO]).count()

        previous_year = (year - 1) if year else None
        previous_year_amount = None
        yoy_delta_pct = None
        if previous_year:
            prev_total = base_qs.filter(offer_date__year=previous_year).aggregate(total=Sum("amount"))["total"] or Decimal("0")
            previous_year_amount = str(prev_total)
            if prev_total:
                yoy_delta_pct = float((total_amount - prev_total) / prev_total * 100)

        # Per stato (conteggio e importo), importi per mese dell'offerta e giorni dell'invio
        # più vecchio ancora senza PO: prima li calcolava la pagina leggendo tutte le righe.
        by_status = {s: {"count": 0, "amount": Decimal("0")} for s in PURCHASE_ORDER_STATUS_ORDER}
        for row in qs.values("status").annotate(n=Count("id"), tot=Sum("amount")):
            by_status[row["status"]] = {"count": row["n"], "amount": row["tot"] or Decimal("0")}
        monthly = [Decimal("0")] * 12
        for row in qs.annotate(m=ExtractMonth("offer_date")).values("m").annotate(tot=Sum("amount")):
            monthly[row["m"] - 1] = row["tot"] or Decimal("0")
        oldest = qs.filter(status=PurchaseOrderStatus.INVIATO, sent_at__isnull=False).aggregate(v=Min("sent_at"))["v"]
        oldest_days = round((timezone.now() - oldest).total_seconds() / 86400) if oldest else None

        return Response({
            "total_amount": str(total_amount),
            "to_send": to_send,
            "waiting": waiting,
            "by_status": {k: {"count": v["count"], "amount": f"{v['amount']:.2f}"} for k, v in by_status.items()},
            "to_invoice": {"count": by_status[PurchaseOrderStatus.RICEVUTO]["count"], "amount": f"{by_status[PurchaseOrderStatus.RICEVUTO]['amount']:.2f}"},
            "monthly_amount": [f"{v:.2f}" for v in monthly],
            "oldest_sent_days": oldest_days,
            "previous_year": previous_year,
            "previous_year_amount": previous_year_amount,
            "yoy_delta_pct": yoy_delta_pct,
        })

    @action(detail=False, methods=["get"], url_path="totals")
    def totals(self, request):
        """Totali dell'elenco con gli stessi filtri della lista (piè della tabella)."""
        qs = self.filter_queryset(self.get_queryset())
        agg = qs.aggregate(n=Count("id"), amount=Sum("amount"), costs=Sum("costs_incurred"))
        return Response({
            "count": agg["n"] or 0,
            "amount": f"{(agg['amount'] or Decimal('0')):.2f}",
            "costs": f"{(agg['costs'] or Decimal('0')):.2f}",
        })

    # ── Workflow: advance / revert ────────────────────────────────────────────

    @action(detail=True, methods=["post"], url_path="advance", permission_classes=[permissions.IsAuthenticated, IsInternalOrPortalDedicatedApp])
    def advance(self, request, pk=None):
        """Avanza di UN passo lo stato (inserito->inviato->ricevuto->fatturato).

        Body multipart opzionale: `document` (PDF) viene aggiunto come nuovo
        PurchaseOrderDocument del kind corrispondente allo stato di
        destinazione (Punto 9: non sovrascrive documenti già caricati).
        """
        if not self._has_change_perm(request):
            return Response({"detail": "Permesso negato."}, status=status.HTTP_403_FORBIDDEN)

        obj = self.get_object()
        self._check_area(obj)
        idx = PURCHASE_ORDER_STATUS_ORDER.index(obj.status)
        if idx >= len(PURCHASE_ORDER_STATUS_ORDER) - 1:
            return Response(
                {"detail": "Il Purchase Order è già nello stato finale (Fatturato)."},
                status=status.HTTP_409_CONFLICT,
            )
        new_status = PURCHASE_ORDER_STATUS_ORDER[idx + 1]
        before_status = obj.status

        # Data del passo (facoltativa, dal dialogo): mai nel futuro; senza, adesso.
        step_at = timezone.now()
        raw_date = (request.data.get("date") or "").strip()
        if raw_date:
            try:
                step_date = date.fromisoformat(raw_date)
            except ValueError:
                return Response({"date": ["Data non valida (AAAA-MM-GG)."]}, status=status.HTTP_400_BAD_REQUEST)
            if step_date > timezone.localdate():
                return Response({"date": ["La data non può essere nel futuro."]}, status=status.HTTP_400_BAD_REQUEST)
            if step_date != timezone.localdate():
                step_at = timezone.make_aware(datetime.combine(step_date, time(12, 0)))

        # PO/Fattura: opzionali, inviabili insieme al PDF quando si avanza
        # rispettivamente a "ricevuto"/"fatturato" (deciso in chat).
        po_number = (request.data.get("purchase_order") or "").strip()
        if po_number:
            obj.purchase_order = po_number
        invoice_num = (request.data.get("invoice_number") or "").strip()
        if invoice_num:
            obj.invoice_number = invoice_num

        uploaded = request.FILES.get("document")
        # 0.9.1 (WP-05, archie-atomicworkflows — audit 2026-08-19,
        # REL-002): il documento caricato e l'avanzamento di stato erano
        # due save() separati senza transaction.atomic() — se obj.save()
        # falliva DOPO che il documento era già stato creato (es. una
        # validazione che scatta più avanti, un errore DB transitorio),
        # restava un PurchaseOrderDocument taggato per il nuovo stato ma
        # con l'entry ancora nello stato vecchio: metadati inconsistenti,
        # un documento "ricevuto" su un PO che risulta ancora "inviato".
        # NOTA: transaction.atomic() protegge solo lo stato DB, non il
        # file scritto su storage da PurchaseOrderDocument.objects.create
        # — un file orfano su disco in caso di rollback resta un rischio
        # residuo minore (nessun impatto di sicurezza/integrità dati,
        # solo spazio disco), non risolvibile lato Django senza un
        # meccanismo di storage transazionale a parte.
        with transaction.atomic():
            if uploaded:
                uploaded = _validate_document(uploaded)
                PurchaseOrderDocument.objects.create(
                    entry=obj,
                    kind=STATUS_DOCUMENT_KIND[new_status],
                    file=uploaded,
                    original_filename=uploaded.name,
                    uploaded_by=request.user,
                )

            obj.status = new_status
            setattr(obj, STATUS_TIMESTAMP_FIELD[new_status], step_at)
            obj.updated_by = request.user
            obj.save()

        log_event(
            actor=request.user, action="update", instance=obj,
            changes={"status": {"from": before_status, "to": new_status}},
            request=request,
        )
        return Response(self.get_serializer(obj).data)

    @action(detail=True, methods=["post"], url_path="revert", permission_classes=[permissions.IsAuthenticated, IsInternalOrPortalDedicatedApp])
    def revert(self, request, pk=None):
        """Torna indietro di UN passo. Azzera il timestamp dello step lasciato
        (il documento eventualmente già caricato resta, non viene cancellato)."""
        if not self._has_change_perm(request):
            return Response({"detail": "Permesso negato."}, status=status.HTTP_403_FORBIDDEN)

        obj = self.get_object()
        self._check_area(obj)
        idx = PURCHASE_ORDER_STATUS_ORDER.index(obj.status)
        if idx == 0:
            return Response(
                {"detail": "Il Purchase Order è già in stato 'Inserito'."},
                status=status.HTTP_409_CONFLICT,
            )
        before_status = obj.status
        new_status = PURCHASE_ORDER_STATUS_ORDER[idx - 1]

        ts_field = STATUS_TIMESTAMP_FIELD.get(before_status)
        obj.status = new_status
        update_fields = ["status", "updated_by", "updated_at"]
        if ts_field:
            setattr(obj, ts_field, None)
            update_fields.append(ts_field)
        obj.updated_by = request.user
        obj.save(update_fields=update_fields)

        log_event(
            actor=request.user, action="update", instance=obj,
            changes={"status": {"from": before_status, "to": new_status}},
            request=request,
        )
        return Response(self.get_serializer(obj).data)

    # ── Documenti PDF (Punto 9: multi-PDF per tipo) ───────────────────────────

    @action(detail=True, methods=["get", "post"], url_path="documents")
    def documents(self, request, pk=None):
        """GET: lista documenti dell'entry. POST (multipart): carica un nuovo
        PDF — `kind` (offer/po/invoice) + `file`. Si aggiunge alla lista,
        non sostituisce eventuali documenti dello stesso kind già presenti.
        """
        obj = self.get_object()

        if request.method == "GET":
            qs = obj.documents.select_related("uploaded_by")
            return Response(PurchaseOrderDocumentSerializer(qs, many=True, context={"request": request}).data)

        if not self._has_change_perm(request):
            return Response({"detail": "Permesso negato."}, status=status.HTTP_403_FORBIDDEN)
        self._check_area(obj)

        kind = (request.data.get("kind") or "").strip()
        if kind not in PurchaseOrderDocumentKind.values:
            return Response({"kind": "Tipo documento non valido."}, status=status.HTTP_400_BAD_REQUEST)

        uploaded = request.FILES.get("file")
        if not uploaded:
            return Response({"file": "Nessun file caricato."}, status=status.HTTP_400_BAD_REQUEST)
        uploaded = _validate_document(uploaded)

        doc = PurchaseOrderDocument.objects.create(
            entry=obj, kind=kind, file=uploaded,
            original_filename=uploaded.name, uploaded_by=request.user,
        )
        log_event(
            actor=request.user, action="update", instance=obj,
            changes={"document_added": {"from": None, "to": f"{kind}: {uploaded.name}"}},
            request=request,
        )
        return Response(
            PurchaseOrderDocumentSerializer(doc, context={"request": request}).data,
            status=status.HTTP_201_CREATED,
        )

    @action(detail=True, methods=["get", "delete"], url_path=r"documents/(?P<doc_pk>\d+)")
    def document_detail(self, request, pk=None, doc_pk=None):
        """GET: scarica il PDF (inline). DELETE: rimuove il singolo documento."""
        obj = self.get_object()
        try:
            doc = obj.documents.get(pk=doc_pk)
        except PurchaseOrderDocument.DoesNotExist:
            return Response({"detail": "Documento non trovato."}, status=status.HTTP_404_NOT_FOUND)

        if request.method == "GET":
            filename = doc.original_filename or (doc.file.name.rsplit("/", 1)[-1] if doc.file else None)
            return protected_media_response(file_field=doc.file, disposition="inline", filename=filename)

        if not self._has_change_perm(request):
            return Response({"detail": "Permesso negato."}, status=status.HTTP_403_FORBIDDEN)

        self._check_area(obj)
        filename = doc.original_filename or doc.file.name
        kind = doc.kind
        doc.delete()
        log_event(
            actor=request.user, action="update", instance=obj,
            changes={"document_removed": {"from": f"{kind}: {filename}", "to": None}},
            request=request,
        )
        return Response(status=status.HTTP_204_NO_CONTENT)

    # ── Rapporto d'intervento: richiesta e rapportino firmato ─────────────────

    _REPORT_PERMS = [permissions.IsAuthenticated, IsInternalOrPortalDedicatedApp]

    def _report_editor(self, request):
        """PO dell'azione, dopo i controlli di modifica (permesso del PO e area)."""
        if not self._has_change_perm(request):
            raise PermissionDenied("Permesso negato.")
        obj = self.get_object()
        self._check_area(obj)
        return obj

    @action(detail=True, methods=["post"], url_path="request-report", permission_classes=_REPORT_PERMS)
    def request_report(self, request, pk=None):
        obj = self._report_editor(request)
        req = report_requests.open_request(obj, request.user)
        log_event(
            actor=request.user, action="update", instance=obj,
            changes={"report_request": {"from": None, "to": f"richiesto a {report_requests.user_label(req.assigned_to)}"}},
            request=request,
        )
        obj = self.get_queryset().get(pk=obj.pk)
        return Response(self.get_serializer(obj).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"], url_path="cancel-report-request", permission_classes=_REPORT_PERMS)
    def cancel_report_request(self, request, pk=None):
        obj = self._report_editor(request)
        req = obj.report_requests.filter(status=PurchaseOrderReportRequestStatus.OPEN).first()
        if req is None:
            return Response({"detail": "Non c'è nessuna richiesta aperta."}, status=status.HTTP_400_BAD_REQUEST)
        report_requests.cancel_request(req, request.user)
        log_event(
            actor=request.user, action="update", instance=obj,
            changes={"report_request": {"from": "richiesta aperta", "to": "annullata"}},
            request=request,
        )
        obj = self.get_queryset().get(pk=obj.pk)
        return Response(self.get_serializer(obj).data)

    @action(detail=True, methods=["get"], url_path="signed-report/pdf")
    def signed_report_pdf(self, request, pk=None):
        obj = self.get_object()
        rep = obj.signed_reports.filter(deleted_at__isnull=True).first()
        if rep is None or not rep.pdf_field:
            return Response({"detail": "Nessun rapportino firmato."}, status=status.HTTP_404_NOT_FOUND)
        return protected_media_response(
            file_field=rep.pdf_field, disposition="inline",
            filename=rep.pdf_field.name.rsplit("/", 1)[-1], mime_type="application/pdf",
        )

    @action(detail=True, methods=["post"], url_path="signed-report/trash", permission_classes=_REPORT_PERMS)
    def signed_report_trash(self, request, pk=None):
        obj = self._report_editor(request)
        rep = obj.signed_reports.filter(deleted_at__isnull=True).first()
        if rep is None:
            return Response({"detail": "Nessun rapportino firmato."}, status=status.HTTP_404_NOT_FOUND)
        rep.soft_delete()
        log_event(
            actor=request.user, action="update", instance=obj,
            changes={"signed_report": {"from": f"{rep.get_company_display()} n. {rep.number}", "to": "nel Cestino"}},
            request=request,
        )
        obj = self.get_queryset().get(pk=obj.pk)
        return Response(self.get_serializer(obj).data)

    @action(detail=True, methods=["post"], url_path="signed-report/restore", permission_classes=_REPORT_PERMS)
    def signed_report_restore(self, request, pk=None):
        obj = self._report_editor(request)
        if obj.signed_reports.filter(deleted_at__isnull=True).exists():
            return Response({"detail": "Il PO ha già un altro rapportino firmato."}, status=status.HTTP_409_CONFLICT)
        rep = obj.signed_reports.filter(deleted_at__isnull=False).order_by("-deleted_at").first()
        if rep is None:
            return Response({"detail": "Nessun rapportino nel Cestino."}, status=status.HTTP_404_NOT_FOUND)
        rep.deleted_at = None
        try:
            with transaction.atomic():
                rep.save(update_fields=["deleted_at", "updated_at"])
                # Il PO torna ad avere un rapportino: una richiesta aperta non ha più senso.
                report_requests.cancel_open_request(obj)
        except IntegrityError:
            return Response({"detail": "Il PO ha già un altro rapportino firmato."}, status=status.HTTP_409_CONFLICT)
        log_event(
            actor=request.user, action="update", instance=obj,
            changes={"signed_report": {"from": "nel Cestino", "to": f"{rep.get_company_display()} n. {rep.number}"}},
            request=request,
        )
        obj = self.get_queryset().get(pk=obj.pk)
        return Response(self.get_serializer(obj).data)
