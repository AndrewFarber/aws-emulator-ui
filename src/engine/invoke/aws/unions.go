package aws

import (
	"bytes"
	"encoding/json"
	"fmt"
	"reflect"
	"slices"
	"strings"
	"sync"

	acmtypes "github.com/aws/aws-sdk-go-v2/service/acm/types"
	cftypes "github.com/aws/aws-sdk-go-v2/service/cloudfront/types"
	cwtypes "github.com/aws/aws-sdk-go-v2/service/cloudwatch/types"
	logstypes "github.com/aws/aws-sdk-go-v2/service/cloudwatchlogs/types"
	cognitodocument "github.com/aws/aws-sdk-go-v2/service/cognitoidentityprovider/document"
	iamtypes "github.com/aws/aws-sdk-go-v2/service/iam/types"
	s3types "github.com/aws/aws-sdk-go-v2/service/s3/types"
	sestypes "github.com/aws/aws-sdk-go-v2/service/sesv2/types"
	ssmtypes "github.com/aws/aws-sdk-go-v2/service/ssm/types"
	xraytypes "github.com/aws/aws-sdk-go-v2/service/xray/types"

	"github.com/AndrewFarber/slipwork/src/engine/invoke"
)

// The SDK writes a union as an interface, with one struct per member, named
// <Union>Member<Name>, holding the member's value in its Value field. JSON
// carries a union as an object with exactly one member: {"Prefix": "logs/"}.
//
// Go can't list an interface's implementations, so each union's variants are
// listed here. A test checks the list covers every union that an operation's
// input or output reaches; adding a service adds its unions here.
var unions = newUnionTable(
	unionOf[s3types.AnalyticsFilter](
		&s3types.AnalyticsFilterMemberAnd{},
		&s3types.AnalyticsFilterMemberPrefix{},
		&s3types.AnalyticsFilterMemberTag{},
	),
	unionOf[s3types.MetricsFilter](
		&s3types.MetricsFilterMemberAccessPointArn{},
		&s3types.MetricsFilterMemberAnd{},
		&s3types.MetricsFilterMemberPrefix{},
		&s3types.MetricsFilterMemberTag{},
	),
	unionOf[s3types.ObjectEncryption](
		&s3types.ObjectEncryptionMemberSSEKMS{},
	),
	unionOf[logstypes.IntegrationDetails](
		&logstypes.IntegrationDetailsMemberOpenSearchIntegrationDetails{},
	),
	unionOf[logstypes.ResourceConfig](
		&logstypes.ResourceConfigMemberOpenSearchResourceConfig{},
	),
	unionOf[ssmtypes.CloudConnectorConfiguration](
		&ssmtypes.CloudConnectorConfigurationMemberAzureConfiguration{},
		&ssmtypes.CloudConnectorConfigurationMemberGcpConfiguration{},
	),
	unionOf[ssmtypes.ExecutionInputs](
		&ssmtypes.ExecutionInputsMemberAutomation{},
	),
	unionOf[ssmtypes.ExecutionPreview](
		&ssmtypes.ExecutionPreviewMemberAutomation{},
	),
	unionOf[ssmtypes.NodeType](
		&ssmtypes.NodeTypeMemberInstance{},
	),
	unionOf[xraytypes.IndexingRuleValue](
		&xraytypes.IndexingRuleValueMemberProbabilistic{},
	),
	unionOf[xraytypes.AnnotationValue](
		&xraytypes.AnnotationValueMemberBooleanValue{},
		&xraytypes.AnnotationValueMemberNumberValue{},
		&xraytypes.AnnotationValueMemberStringValue{},
	),
	unionOf[xraytypes.IndexingRuleValueUpdate](
		&xraytypes.IndexingRuleValueUpdateMemberProbabilistic{},
	),
	unionOf[cwtypes.EvaluationCriteria](
		&cwtypes.EvaluationCriteriaMemberPromQLCriteria{},
	),
	unionOf[cwtypes.EvaluationWindow](
		&cwtypes.EvaluationWindowMemberSlidingWindow{},
		&cwtypes.EvaluationWindowMemberWallClockWindow{},
	),
	unionOf[iamtypes.WorkloadIdentityOutboundSignerConfiguration](
		&iamtypes.WorkloadIdentityOutboundSignerConfigurationMemberX509{},
	),
	unionOf[iamtypes.WorkloadIdentityOutboundSignerDetailConfiguration](
		&iamtypes.WorkloadIdentityOutboundSignerDetailConfigurationMemberJwt{},
		&iamtypes.WorkloadIdentityOutboundSignerDetailConfigurationMemberX509{},
	),
	unionOf[iamtypes.PolicyIdentifier](
		&iamtypes.PolicyIdentifierMemberInlinePolicyIdentifier{},
		&iamtypes.PolicyIdentifierMemberPolicyArn{},
		&iamtypes.PolicyIdentifierMemberPolicyType{},
	),
	unionOf[sestypes.SigningScheme](
		&sestypes.SigningSchemeMemberDefaultScheme{},
		&sestypes.SigningSchemeMemberSmimeScheme{},
	),
	unionOf[acmtypes.PrevalidationOptions](
		&acmtypes.PrevalidationOptionsMemberDnsPrevalidation{},
	),
	unionOf[acmtypes.CertificateAuthority](
		&acmtypes.CertificateAuthorityMemberPublicCertificateAuthority{},
	),
	unionOf[acmtypes.PrevalidationDetails](
		&acmtypes.PrevalidationDetailsMemberDnsPrevalidation{},
	),
	unionOf[acmtypes.InventoryAggregateRequest](
		&acmtypes.InventoryAggregateRequestMemberExpiryWindow{},
		&acmtypes.InventoryAggregateRequestMemberHighestFindingSeverity{},
		&acmtypes.InventoryAggregateRequestMemberInUse{},
		&acmtypes.InventoryAggregateRequestMemberIssuanceType{},
		&acmtypes.InventoryAggregateRequestMemberKeyAlgorithm{},
		&acmtypes.InventoryAggregateRequestMemberRegion{},
	),
	unionOf[acmtypes.ValidationChallenge](
		&acmtypes.ValidationChallengeMemberDnsValidationChallenge{},
		&acmtypes.ValidationChallengeMemberEmailValidationChallenge{},
	),
	unionOf[acmtypes.FindingScope](
		&acmtypes.FindingScopeMemberSeries{},
	),
	unionOf[acmtypes.InventoryRelatedResourceMetadata](
		&acmtypes.InventoryRelatedResourceMetadataMemberAcmCertificate{},
		&acmtypes.InventoryRelatedResourceMetadataMemberPcaCertificateAuthority{},
	),
	unionOf[acmtypes.UsageTarget](
		&acmtypes.UsageTargetMemberArn{},
		&acmtypes.UsageTargetMemberResourceIdentifier{},
	),
	unionOf[acmtypes.AgentUsageDetail](
		&acmtypes.AgentUsageDetailMemberAutomation{},
		&acmtypes.AgentUsageDetailMemberDiscovery{},
	),
	unionOf[acmtypes.CertificateFilterStatement](
		&acmtypes.CertificateFilterStatementMemberAnd{},
		&acmtypes.CertificateFilterStatementMemberFilter{},
		&acmtypes.CertificateFilterStatementMemberNot{},
		&acmtypes.CertificateFilterStatementMemberOr{},
	),
	unionOf[acmtypes.CertificateMetadata](
		&acmtypes.CertificateMetadataMemberAcmCertificateMetadata{},
	),
	unionOf[acmtypes.GeneralName](
		&acmtypes.GeneralNameMemberDirectoryName{},
		&acmtypes.GeneralNameMemberDnsName{},
		&acmtypes.GeneralNameMemberIpAddress{},
		&acmtypes.GeneralNameMemberOtherName{},
		&acmtypes.GeneralNameMemberRegisteredId{},
		&acmtypes.GeneralNameMemberRfc822Name{},
		&acmtypes.GeneralNameMemberUniformResourceIdentifier{},
	),
	unionOf[acmtypes.InventoryFilterStatement](
		&acmtypes.InventoryFilterStatementMemberAnd{},
		&acmtypes.InventoryFilterStatementMemberFilter{},
		&acmtypes.InventoryFilterStatementMemberNot{},
		&acmtypes.InventoryFilterStatementMemberOr{},
	),
	unionOf[ssmtypes.ConfigurationTargets](
		&ssmtypes.ConfigurationTargetsMemberSubscriptions{},
	),
	unionOf[ssmtypes.GcpConfigurationTargets](
		&ssmtypes.GcpConfigurationTargetsMemberProjects{},
	),
	unionOf[acmtypes.CertificateFilter](
		&acmtypes.CertificateFilterMemberAcmCertificateMetadataFilter{},
		&acmtypes.CertificateFilterMemberCertificateArn{},
		&acmtypes.CertificateFilterMemberX509AttributeFilter{},
	),
	unionOf[acmtypes.InventoryFilterPredicate](
		&acmtypes.InventoryFilterPredicateMemberAccountId{},
		&acmtypes.InventoryFilterPredicateMemberAcmCertificateArn{},
		&acmtypes.InventoryFilterPredicateMemberDomain{},
		&acmtypes.InventoryFilterPredicateMemberHighestFindingSeverity{},
		&acmtypes.InventoryFilterPredicateMemberIdentifier{},
		&acmtypes.InventoryFilterPredicateMemberIssuanceType{},
		&acmtypes.InventoryFilterPredicateMemberIssuer{},
		&acmtypes.InventoryFilterPredicateMemberIssuerWords{},
		&acmtypes.InventoryFilterPredicateMemberKeyAlgorithm{},
		&acmtypes.InventoryFilterPredicateMemberMaterialType{},
		&acmtypes.InventoryFilterPredicateMemberNotAfter{},
		&acmtypes.InventoryFilterPredicateMemberPcaCertificateArn{},
		&acmtypes.InventoryFilterPredicateMemberPcaCertificateAuthorityArn{},
		&acmtypes.InventoryFilterPredicateMemberRegion{},
		&acmtypes.InventoryFilterPredicateMemberRelatedResourceType{},
		&acmtypes.InventoryFilterPredicateMemberSignatureAlgorithm{},
		&acmtypes.InventoryFilterPredicateMemberUsageStatus{},
	),
	unionOf[acmtypes.AcmCertificateMetadataFilter](
		&acmtypes.AcmCertificateMetadataFilterMemberAcmeAccountId{},
		&acmtypes.AcmCertificateMetadataFilterMemberAcmeEndpointArn{},
		&acmtypes.AcmCertificateMetadataFilterMemberCertificateKeyPairOrigin{},
		&acmtypes.AcmCertificateMetadataFilterMemberExported{},
		&acmtypes.AcmCertificateMetadataFilterMemberExportOption{},
		&acmtypes.AcmCertificateMetadataFilterMemberInUse{},
		&acmtypes.AcmCertificateMetadataFilterMemberManagedBy{},
		&acmtypes.AcmCertificateMetadataFilterMemberRenewalStatus{},
		&acmtypes.AcmCertificateMetadataFilterMemberRootHierarchyType{},
		&acmtypes.AcmCertificateMetadataFilterMemberStatus{},
		&acmtypes.AcmCertificateMetadataFilterMemberType{},
		&acmtypes.AcmCertificateMetadataFilterMemberValidationMethod{},
	),
	unionOf[acmtypes.X509AttributeFilter](
		&acmtypes.X509AttributeFilterMemberExtendedKeyUsage{},
		&acmtypes.X509AttributeFilterMemberKeyAlgorithm{},
		&acmtypes.X509AttributeFilterMemberKeyUsage{},
		&acmtypes.X509AttributeFilterMemberNotAfter{},
		&acmtypes.X509AttributeFilterMemberNotBefore{},
		&acmtypes.X509AttributeFilterMemberSerialNumber{},
		&acmtypes.X509AttributeFilterMemberSubject{},
		&acmtypes.X509AttributeFilterMemberSubjectAlternativeName{},
	),
	unionOf[acmtypes.SubjectAlternativeNameFilter](
		&acmtypes.SubjectAlternativeNameFilterMemberDnsName{},
	),
	unionOf[acmtypes.SubjectFilter](
		&acmtypes.SubjectFilterMemberCommonName{},
	),
	unionOf[cftypes.CaCertificatesBundleSource](
		&cftypes.CaCertificatesBundleSourceMemberCaCertificatesBundleS3Location{},
	),
)

// unknownUnionMemberTypes are the SDK's variants for a member it doesn't
// know, which only arrive in output: one per service package with unions.
// Each has a Tag (the member's name) and a Value (its raw JSON).
var unknownUnionMemberTypes = map[reflect.Type]bool{
	reflect.TypeFor[*acmtypes.UnknownUnionMember]():  true,
	reflect.TypeFor[*cftypes.UnknownUnionMember]():   true,
	reflect.TypeFor[*cwtypes.UnknownUnionMember]():   true,
	reflect.TypeFor[*iamtypes.UnknownUnionMember]():  true,
	reflect.TypeFor[*logstypes.UnknownUnionMember](): true,
	reflect.TypeFor[*s3types.UnknownUnionMember]():   true,
	reflect.TypeFor[*sestypes.UnknownUnionMember]():  true,
	reflect.TypeFor[*ssmtypes.UnknownUnionMember]():  true,
	reflect.TypeFor[*xraytypes.UnknownUnionMember](): true,
}

// documents lists the SDK's document types, its way of carrying any JSON
// value, one per service package that has them, with the constructor that
// wraps a decoded value. Like unions, they are interfaces: a test checks
// every interface an operation reaches is one or the other.
var documents = map[reflect.Type]func(value any) any{
	reflect.TypeFor[cognitodocument.Interface](): func(value any) any { return cognitodocument.NewLazyDocument(value) },
}

// smithyDocument is what every document type can do: write its JSON.
type smithyDocument interface {
	MarshalSmithyDocument() ([]byte, error)
}

// union is one union: its interface type and its variants by member name.
type union struct {
	iface    reflect.Type
	variants map[string]reflect.Type
}

// unionOf lists the variants of the union U.
func unionOf[U any](variants ...U) union {
	iface := reflect.TypeFor[U]()
	u := union{iface: iface, variants: map[string]reflect.Type{}}
	for _, variant := range variants {
		variantType := reflect.TypeOf(variant)
		u.variants[memberName(iface, variantType)] = variantType
	}
	return u
}

// memberName is a variant's member name: AnalyticsFilterMemberPrefix is the
// Prefix member of AnalyticsFilter.
func memberName(iface, variant reflect.Type) string {
	return strings.TrimPrefix(variant.Elem().Name(), iface.Name()+"Member")
}

// unionTable finds unions by interface type, and remembers which types
// reach one, so types that don't keep plain JSON decoding.
type unionTable struct {
	byInterface map[reflect.Type]union

	mu      sync.Mutex
	reaches map[reflect.Type]bool
}

func newUnionTable(list ...union) *unionTable {
	table := &unionTable{byInterface: map[reflect.Type]union{}, reaches: map[reflect.Type]bool{}}
	for _, u := range list {
		table.byInterface[u.iface] = u
	}
	return table
}

// reachesUnion reports whether a value of type t can hold a union.
func (u *unionTable) reachesUnion(t reflect.Type) bool {
	u.mu.Lock()
	defer u.mu.Unlock()
	return u.reachesLocked(t, map[reflect.Type]bool{})
}

func (u *unionTable) reachesLocked(t reflect.Type, visiting map[reflect.Type]bool) bool {
	if known, found := u.reaches[t]; found {
		return known
	}
	if visiting[t] {
		return false
	}
	visiting[t] = true

	reaches := false
	switch t.Kind() {
	case reflect.Interface:
		_, isDocument := documents[t]
		_, isUnion := u.byInterface[t]
		reaches = isDocument || isUnion
	case reflect.Pointer, reflect.Slice, reflect.Array, reflect.Map:
		reaches = u.reachesLocked(t.Elem(), visiting)
	case reflect.Struct:
		for field := range t.Fields() {
			if field.IsExported() && u.reachesLocked(field.Type, visiting) {
				reaches = true
				break
			}
		}
	default:
	}
	u.reaches[t] = reaches
	return reaches
}

// decodeValue decodes JSON into the value into, reading unions by member name.
// Types that reach no union decode as plain JSON; path names the member for
// errors, such as "AnalyticsConfiguration.Filter".
func (u *unionTable) decodeValue(raw json.RawMessage, into reflect.Value, path string) error {
	if !u.reachesUnion(into.Type()) {
		return decodeStrict(raw, into.Addr().Interface(), path)
	}
	if bytes.Equal(bytes.TrimSpace(raw), []byte("null")) {
		return nil
	}

	switch into.Kind() {
	case reflect.Pointer:
		value := reflect.New(into.Type().Elem())
		if err := u.decodeValue(raw, value.Elem(), path); err != nil {
			return err
		}
		into.Set(value)
		return nil
	case reflect.Struct:
		return u.decodeStruct(raw, into, path)
	case reflect.Slice:
		var items []json.RawMessage
		if err := decodeStrict(raw, &items, path); err != nil {
			return err
		}
		slice := reflect.MakeSlice(into.Type(), len(items), len(items))
		for i, item := range items {
			if err := u.decodeValue(item, slice.Index(i), fmt.Sprintf("%s[%d]", path, i)); err != nil {
				return err
			}
		}
		into.Set(slice)
		return nil
	case reflect.Map:
		var entries map[string]json.RawMessage
		if err := decodeStrict(raw, &entries, path); err != nil {
			return err
		}
		decoded := reflect.MakeMapWithSize(into.Type(), len(entries))
		for key, entry := range entries {
			value := reflect.New(into.Type().Elem()).Elem()
			if err := u.decodeValue(entry, value, path+"."+key); err != nil {
				return err
			}
			decoded.SetMapIndex(reflect.ValueOf(key).Convert(into.Type().Key()), value)
		}
		into.Set(decoded)
		return nil
	case reflect.Interface:
		if newDocument, isDocument := documents[into.Type()]; isDocument {
			return decodeDocument(raw, into, newDocument, path)
		}
		return u.decodeUnion(raw, into, path)
	default:
		return decodeStrict(raw, into.Addr().Interface(), path)
	}
}

// decodeStruct decodes a JSON object into a struct by member name, refusing
// members the struct doesn't have.
func (u *unionTable) decodeStruct(raw json.RawMessage, into reflect.Value, path string) error {
	var members map[string]json.RawMessage
	if err := decodeStrict(raw, &members, path); err != nil {
		return err
	}
	for name, member := range members {
		field, found := into.Type().FieldByName(name)
		if !found || !field.IsExported() || field.Anonymous {
			return fmt.Errorf("%w: %s: unknown member %q", invoke.ErrInvalidInput, describePath(path), name)
		}
		if err := u.decodeValue(member, into.FieldByIndex(field.Index), joinPath(path, name)); err != nil {
			return err
		}
	}
	return nil
}

// decodeDocument decodes any JSON value into a document.
func decodeDocument(raw json.RawMessage, into reflect.Value, newDocument func(any) any, path string) error {
	var value any
	if err := decodeStrict(raw, &value, path); err != nil {
		return err
	}
	into.Set(reflect.ValueOf(newDocument(value)))
	return nil
}

// encodeDocument returns a document's JSON value. A document that can't
// write itself is written as null rather than failing the whole output.
func encodeDocument(value reflect.Value) any {
	if value.IsNil() {
		return nil
	}
	document, ok := value.Interface().(smithyDocument)
	if !ok {
		return nil
	}
	encoded, err := document.MarshalSmithyDocument()
	if err != nil {
		return nil
	}
	var decoded any
	if err := json.Unmarshal(encoded, &decoded); err != nil {
		return nil
	}
	return decoded
}

// decodeUnion decodes {"Member": value} into the union's variant for Member.
func (u *unionTable) decodeUnion(raw json.RawMessage, into reflect.Value, path string) error {
	known, found := u.byInterface[into.Type()]
	if !found {
		return fmt.Errorf("%w: %s: %s can't be sent as JSON", invoke.ErrInvalidInput, describePath(path), into.Type())
	}
	var members map[string]json.RawMessage
	if err := decodeStrict(raw, &members, path); err != nil {
		return err
	}
	if len(members) != 1 {
		return fmt.Errorf("%w: %s: a union takes exactly one member of %s, got %d",
			invoke.ErrInvalidInput, describePath(path), memberNames(known), len(members))
	}
	for name, member := range members {
		variantType, found := known.variants[name]
		if !found {
			return fmt.Errorf("%w: %s: unknown member %q; want one of %s",
				invoke.ErrInvalidInput, describePath(path), name, memberNames(known))
		}
		variant := reflect.New(variantType.Elem())
		if err := u.decodeValue(member, variant.Elem().FieldByName("Value"), joinPath(path, name)); err != nil {
			return err
		}
		into.Set(variant)
	}
	return nil
}

// encodeValue returns a value JSON can encode, with each union written as
// {"Member": value}. Types that reach no union are returned as they are.
func (u *unionTable) encodeValue(value reflect.Value) any {
	if !value.IsValid() {
		return nil
	}
	if !u.reachesUnion(value.Type()) {
		return value.Interface()
	}

	switch value.Kind() {
	case reflect.Pointer:
		if value.IsNil() {
			return nil
		}
		return u.encodeValue(value.Elem())
	case reflect.Struct:
		members := map[string]any{}
		for field, fieldValue := range value.Fields() {
			if field.IsExported() && !field.Anonymous {
				members[field.Name] = u.encodeValue(fieldValue)
			}
		}
		return members
	case reflect.Slice:
		if value.IsNil() {
			return nil
		}
		items := make([]any, value.Len())
		for i := range items {
			items[i] = u.encodeValue(value.Index(i))
		}
		return items
	case reflect.Map:
		if value.IsNil() {
			return nil
		}
		entries := map[string]any{}
		for key, entry := range value.Seq2() {
			entries[fmt.Sprint(key.Interface())] = u.encodeValue(entry)
		}
		return entries
	case reflect.Interface:
		if _, isDocument := documents[value.Type()]; isDocument {
			return encodeDocument(value)
		}
		return u.encodeUnion(value)
	default:
		return value.Interface()
	}
}

func (u *unionTable) encodeUnion(value reflect.Value) any {
	if value.IsNil() {
		return nil
	}
	variant := value.Elem()
	if unknownUnionMemberTypes[variant.Type()] {
		tag := variant.Elem().FieldByName("Tag").String()
		raw := variant.Elem().FieldByName("Value").Bytes()
		return map[string]any{tag: raw}
	}
	name := memberName(value.Type(), variant.Type())
	return map[string]any{name: u.encodeValue(variant.Elem().FieldByName("Value"))}
}

// decodeStrict decodes JSON into v, refusing unknown members.
func decodeStrict(raw json.RawMessage, v any, path string) error {
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(v); err != nil {
		return fmt.Errorf("%w: %s: %w", invoke.ErrInvalidInput, describePath(path), err)
	}
	return nil
}

func memberNames(u union) string {
	var names []string
	for name := range u.variants {
		names = append(names, name)
	}
	slices.Sort(names)
	return strings.Join(names, ", ")
}

func joinPath(path, name string) string {
	if path == "" {
		return name
	}
	return path + "." + name
}

func describePath(path string) string {
	if path == "" {
		return "input"
	}
	return path
}
