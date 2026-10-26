package model_b

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"time"

	"backend/internal/config"
)

// Client is the HTTP client for Model B API
type Client struct {
	httpClient *http.Client
	baseURL    string
	apiKey     string
	model      string
}

// NewClient creates a new Model B client
func NewClient(cfg config.ModelBConfig) *Client {
	return &Client{
		httpClient: &http.Client{Timeout: 60 * time.Second},
		baseURL:    cfg.BaseURL,
		apiKey:     cfg.APIKey,
		model:      cfg.Model,
	}
}

// CompanyProfile represents company data for Model B
type CompanyProfile struct {
	SyntheticU                string   `json:"synthetic_u"`
	OrgType                   string   `json:"org_type"`
	OKFSName                  string   `json:"okfs_name"`
	CompanyAgeYearsGradation  string   `json:"company_age_years_gradation"`
	EcoMarkLabel              string   `json:"eco_mark_label"`
	MainOKVEDCode             string   `json:"mainokved_code"`
	MainOKVEDName             string   `json:"mainokved_name"`
	AmountWorkersFNSGradation string   `json:"amount_workers_fns_gradation"`
	CLType                    string   `json:"cl_type"`
	CLProductRKOMark          *bool    `json:"cl_product_rko_mark,omitempty"`
	CLProductGARMark          *bool    `json:"cl_product_gar_mark,omitempty"`
	CLProductLOAMark          *bool    `json:"cl_product_loa_mark,omitempty"`
	CLProductLEAMark          *bool    `json:"cl_product_lea_mark,omitempty"`
	CLProductDEPMark          *bool    `json:"cl_product_dep_mark,omitempty"`
	CLProductZPPMark          *bool    `json:"cl_product_zpp_mark,omitempty"`
	FTSCountryName            string   `json:"fts_country_name"`
	FactoringMark             *bool    `json:"factoring_mark,omitempty"`
	RevenueCompany            *int64   `json:"revenue_company,omitempty"`
	GroupID                   string   `json:"group_id"`
	City                      string   `json:"city"`
	Region                    string   `json:"region"`
	BusinessSizeFNS           string   `json:"business_size_fns"`
	AdditionalSectors         []string `json:"additional_sectors"`
	Group                     *GroupProfile `json:"group,omitempty"`
}

// GroupProfile represents group data for Model B
type GroupProfile struct {
	GroupID             string            `json:"group_id"`
	TargetCompanyIDs    []string          `json:"target_company_ids"`
	RevenueSum          *int64            `json:"revenue_sum,omitempty"`
	BusinessSizeBank    string            `json:"business_size_bank"`
	OwnSectors          []string          `json:"own_sectors"`
	MainOKVEDCodes      []string          `json:"mainokved_codes"`
	Regions             []string          `json:"regions"`
	Cities              []string          `json:"cities"`
	FTSCountries        []string          `json:"fts_countries"`
	OwnershipForms      []string          `json:"ownership_forms"`
	DevelopmentStages   []string          `json:"development_stages"`
	MainOKVEDNames      map[string][]string `json:"mainokved_names"`
	AdditionalSectors   []string          `json:"additional_sectors"`
}

// NewsDigest represents a news digest for Model B
type NewsDigest struct {
	ID               int64    `json:"id"`
	IndustryIDList   []string `json:"industry_id_list"`
	Region           *string  `json:"region,omitempty"`
	City             *string  `json:"city,omitempty"`
	Country          string   `json:"country"`
	Source           string   `json:"source"`
	Text             string   `json:"text"`
	CreatedAt        string   `json:"created_at"`
}

// PushRequest is the request body for Model B push endpoint
type PushRequest struct {
	CompanyProfile CompanyProfile  `json:"company_profile"`
	NewsDigests    []NewsDigest    `json:"news_digests"`
	UserQuery      *string         `json:"user_query"` // always null for push
}

// ChatRequest is the request body for Model B chat endpoint
type ChatRequest struct {
	CompanyProfile CompanyProfile `json:"company_profile"`
	NewsDigests    []NewsDigest   `json:"news_digests"`
	UserQuery      *string        `json:"user_query,omitempty"`
}

// PushResponse is the response from Model B push endpoint
type PushResponse struct {
	PushFlag bool   `json:"push_flag"`
	Text     string `json:"text"`
}

// ChatResponse is the response from Model B chat endpoint
type ChatResponse struct {
	Text string `json:"text"`
}

// Push calls Model B push endpoint
func (c *Client) Push(ctx context.Context, req PushRequest) (*PushResponse, error) {
	resp := &PushResponse{}
	err := c.callModelB(ctx, "/push", req, resp)
	return resp, err
}

// Chat calls Model B chat endpoint
func (c *Client) Chat(ctx context.Context, req ChatRequest) (*ChatResponse, error) {
	resp := &ChatResponse{}
	err := c.callModelB(ctx, "/chat", req, resp)
	return resp, err
}

// callModelB makes the HTTP request to Model B API
func (c *Client) callModelB(ctx context.Context, endpoint string, reqBody interface{}, respBody interface{}) error {
	url := c.baseURL + endpoint

	jsonBody, err := json.Marshal(reqBody)
	if err != nil {
		return fmt.Errorf("marshal request: %w", err)
	}

	httpReq, err := http.NewRequestWithContext(ctx, "POST", url, bytes.NewReader(jsonBody))
	if err != nil {
		return fmt.Errorf("create request: %w", err)
	}

	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("Authorization", "Bearer "+c.apiKey)
	httpReq.Header.Set("X-Model", c.model)

	resp, err := c.httpClient.Do(httpReq)
	if err != nil {
		return fmt.Errorf("http request: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("model B returned status %d", resp.StatusCode)
	}

	if err := json.NewDecoder(resp.Body).Decode(respBody); err != nil {
		return fmt.Errorf("decode response: %w", err)
	}

	return nil
}